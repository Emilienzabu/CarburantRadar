import { alertSubscription, extraAlert, EXTRA_ALERT_LIMIT, LedgerError, operationId } from './features.mjs';
export { LedgerError } from './features.mjs';

const parisDate = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit',
});
const dayMs = 86400000;
const renewalGraceMs = 2 * 3600000;
const rewardLimit = 10;
const rewardWindowMs = 5 * 3600000;

function normalizedCode(value) {
  const code = typeof value === 'string' ? value.trim().toUpperCase().replaceAll('-', '') : '';
  if (!/^[0-9A-F]{24}$/.test(code)) throw new LedgerError('code_invalid', 404);
  return code;
}

async function digest(code) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
}

function plusMonths(now, months) {
  const date = new Date(now);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const end = new Date(date);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  date.setUTCDate(Math.min(day, end.getUTCDate()));
  return date.getTime();
}

export class PlusLedger {
  constructor(sql, transaction, initialCredits = 5, {freeAccess = false} = {}) {
    this.freeAccess = freeAccess;
    this.sql = sql;
    this.transaction = transaction;
    this.initialCredits = initialCredits;
    this.subscriptionUpdates = new Map();
    this.billingRefreshes = new Map();
    this.checkoutLocks = new Set();
    sql.exec(`
      CREATE TABLE IF NOT EXISTS contest_check_status (
        edition INTEGER PRIMARY KEY, state TEXT NOT NULL, checkedAt INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS contest_entry (
        edition INTEGER NOT NULL, account TEXT NOT NULL, email TEXT NOT NULL,
        name TEXT NOT NULL, instagram TEXT NOT NULL, registered INTEGER NOT NULL,
        PRIMARY KEY (edition, account)
      );
      CREATE TABLE IF NOT EXISTS contest_verified (
        edition INTEGER NOT NULL, account TEXT NOT NULL, PRIMARY KEY (edition, account)
      );
      CREATE TABLE IF NOT EXISTS contest_winner (
        edition INTEGER PRIMARY KEY, account TEXT NOT NULL, email TEXT NOT NULL,
        name TEXT NOT NULL, code TEXT NOT NULL, hash TEXT NOT NULL UNIQUE, delivery TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS member (
        account TEXT PRIMARY KEY NOT NULL,
        credits INTEGER NOT NULL DEFAULT 5,
        last_claim TEXT NOT NULL,
        gift_until INTEGER,
        gift_lifetime INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS erased_member (account TEXT PRIMARY KEY NOT NULL);
      CREATE TABLE IF NOT EXISTS gift_removed (hash TEXT PRIMARY KEY NOT NULL, removed INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS gift_code (
        hash TEXT PRIMARY KEY NOT NULL,
        months INTEGER,
        deadline INTEGER,
        uses_left INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS gift_use (
        hash TEXT NOT NULL,
        account TEXT NOT NULL,
        PRIMARY KEY (hash, account)
      );
      CREATE TABLE IF NOT EXISTS gift_metadata (
        hash TEXT PRIMARY KEY NOT NULL, created INTEGER NOT NULL, label TEXT NOT NULL, max_uses INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS gift_use_metadata (
        hash TEXT NOT NULL, account TEXT NOT NULL, email TEXT NOT NULL, used INTEGER NOT NULL,
        PRIMARY KEY (hash, account)
      );
      CREATE TABLE IF NOT EXISTS stripe_customer (
        account TEXT PRIMARY KEY NOT NULL,
        customer TEXT UNIQUE NOT NULL
      );
      CREATE TABLE IF NOT EXISTS stripe_checkout (
        account TEXT PRIMARY KEY NOT NULL,
        attempt TEXT NOT NULL,
        plan TEXT NOT NULL,
        expires INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS stripe_checkout_session (
        account TEXT PRIMARY KEY NOT NULL,
        attempt TEXT NOT NULL,
        session_id TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS stripe_subscription (
        id TEXT PRIMARY KEY NOT NULL,
        account TEXT NOT NULL,
        paid_until INTEGER NOT NULL,
        status TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS stripe_subscription_account ON stripe_subscription(account);
      CREATE TABLE IF NOT EXISTS stripe_event (
        id TEXT PRIMARY KEY NOT NULL, received INTEGER NOT NULL, applied INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS stripe_event_received ON stripe_event(received);
      CREATE TABLE IF NOT EXISTS stripe_billing_details (
        id TEXT PRIMARY KEY NOT NULL, plan TEXT, period_end INTEGER,
        cancel_at_period_end INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS stripe_billing_check (
        account TEXT PRIMARY KEY NOT NULL, checked INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS credit_entry (
        id INTEGER PRIMARY KEY, account TEXT NOT NULL, amount INTEGER NOT NULL,
        reason TEXT NOT NULL, time INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS credit_entry_account ON credit_entry(account, id DESC);
      CREATE INDEX IF NOT EXISTS credit_entry_reason_time ON credit_entry(account, reason, time);
      CREATE TABLE IF NOT EXISTS credit_access (
        account TEXT NOT NULL,
        feature TEXT NOT NULL,
        expires INTEGER NOT NULL,
        PRIMARY KEY (account, feature)
      );
      CREATE TABLE IF NOT EXISTS ad_reward (
        event TEXT PRIMARY KEY NOT NULL,
        account TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS preview_ad (
        account TEXT PRIMARY KEY, id TEXT NOT NULL, ready INTEGER NOT NULL, expires INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS request_limit (
        account TEXT NOT NULL, bucket TEXT NOT NULL, expires INTEGER NOT NULL, count INTEGER NOT NULL,
        PRIMARY KEY (account, bucket)
      );
      CREATE INDEX IF NOT EXISTS request_limit_expires ON request_limit(expires);
      CREATE TABLE IF NOT EXISTS trip_result (
        account TEXT NOT NULL, comparison TEXT NOT NULL, params TEXT NOT NULL,
        result TEXT NOT NULL, expires INTEGER NOT NULL,
        PRIMARY KEY (account, comparison)
      );
      CREATE INDEX IF NOT EXISTS trip_result_expiry ON trip_result(expires);
      CREATE INDEX IF NOT EXISTS trip_result_params ON trip_result(account, params, expires);
      CREATE TABLE IF NOT EXISTS extra_alert (
        account TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, until INTEGER, removed INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (account, id)
      );
      CREATE TABLE IF NOT EXISTS extra_alert_delivery (
        account TEXT NOT NULL, id TEXT NOT NULL, day TEXT NOT NULL,
        PRIMARY KEY (account, id)
      );
    `);
    if (!sql.exec('PRAGMA table_info(member)').toArray().some(column => column.name === 'last_claim_at')) {
      this.transaction(() => {
        sql.exec('ALTER TABLE member ADD COLUMN last_claim_at INTEGER');
        sql.exec(`UPDATE member SET last_claim_at = (SELECT MAX(time) FROM credit_entry
          WHERE credit_entry.account = member.account AND reason = 'daily' AND amount = 1)`);
      });
    }
    if (!sql.exec('PRAGMA table_info(stripe_event)').toArray().some(column => column.name === 'applied')) {
      sql.exec('ALTER TABLE stripe_event ADD COLUMN applied INTEGER NOT NULL DEFAULT 0');
    }
    if (!sql.exec('PRAGMA table_info(stripe_subscription)').toArray().some(column => column.name === 'grace_until')) {
      sql.exec('ALTER TABLE stripe_subscription ADD COLUMN grace_until INTEGER NOT NULL DEFAULT 0');
    }
    sql.exec(`
      CREATE TRIGGER IF NOT EXISTS member_nonnegative_insert BEFORE INSERT ON member
        WHEN NEW.credits < 0 BEGIN SELECT RAISE(ABORT, 'negative credits'); END;
      CREATE TRIGGER IF NOT EXISTS member_nonnegative_update BEFORE UPDATE OF credits ON member
        WHEN NEW.credits < 0 BEGIN SELECT RAISE(ABORT, 'negative credits'); END;
    `);
    const alertColumns = sql.exec('PRAGMA table_info(extra_alert)').toArray();
    for (const column of ['paused', 'activated']) {
      if (!alertColumns.some(existing => existing.name === column)) {
        sql.exec('ALTER TABLE extra_alert ADD COLUMN ' + column + ' INTEGER NOT NULL DEFAULT 0');
      }
    }
  }

  row(query, ...values) {
    return this.sql.exec(query, ...values).toArray()[0];
  }

  member(account, now, created = null) {
    if (this.isErased(account)) throw new LedgerError('account_erased', 410);
    const existing = this.row('SELECT * FROM member WHERE account = ?', account);
    if (existing) return existing;
    // L’ancienne colonne reste présente pour les bases déjà déployées.
    this.sql.exec("INSERT INTO member(account, credits, last_claim) VALUES (?, ?, '')", account, this.initialCredits);
    return this.row('SELECT * FROM member WHERE account = ?', account);
  }

  status(account, now, created) {
    const member = this.member(account, now, created);
    const nextClaimAt = member.last_claim_at === null ? null : member.last_claim_at + dayMs;
    return {
      credits: member.credits, canClaimToday: nextClaimAt === null || now >= nextClaimAt,
      lastClaimAt: member.last_claim_at, nextClaimAt, serverTime: now,
      plus: this.access(account, now, member),
    };
  }

  access(account, now, member = this.row('SELECT gift_lifetime, gift_until FROM member WHERE account = ?', account)) {
    if (!member) return {active: false, lifetime: false, until: null};
    const lifetime = member.gift_lifetime === 1;
    const paid = this.row('SELECT MAX(MAX(paid_until, grace_until)) AS until FROM stripe_subscription WHERE account = ?', account).until;
    const until = lifetime ? null : Math.max(member.gift_until || 0, paid || 0) || null;
    return {active: lifetime || (until !== null && until > now), lifetime, until};
  }

  creditEntry(account, amount, reason, now) {
    this.sql.exec('INSERT INTO credit_entry(account, amount, reason, time) VALUES (?, ?, ?, ?)', account, amount, reason, now);
  }

  history(account) {
    return this.sql.exec('SELECT id, amount, reason, time FROM credit_entry WHERE account = ? ORDER BY id DESC LIMIT 20', account).toArray();
  }

  registerContest(edition, account, email, name, instagram, now) {
    this.sql.exec(`INSERT INTO contest_entry
      SELECT ?, ?, ?, ?, ?, ? WHERE NOT EXISTS
        (SELECT 1 FROM contest_entry WHERE edition = ? AND instagram = ?)
      ON CONFLICT(edition, account) DO NOTHING`, edition, account, email, name, instagram, now,
      edition, instagram);
  }

  contestAdmin(edition, offset) {
    const rows = this.sql.exec(`SELECT e.account, e.name, e.instagram, v.account IS NOT NULL AS verified
      FROM contest_entry e LEFT JOIN contest_verified v USING (edition, account)
      WHERE e.edition = ? ORDER BY e.registered, e.account LIMIT 51 OFFSET ?`, edition, offset).toArray();
    const winner = this.row('SELECT name, delivery FROM contest_winner WHERE edition = ?', edition);
    return {entries: rows.slice(0, 50), next: rows.length > 50 ? offset + 50 : null, winner: winner ?? null};
  }

  verifyContest(edition, account, verified) {
    this.transaction(() => {
      if (this.row('SELECT 1 FROM contest_winner WHERE edition = ?', edition)) throw new LedgerError('contest_drawn', 409);
      if (!this.row('SELECT 1 FROM contest_entry WHERE edition = ? AND account = ?', edition, account)) {
        throw new LedgerError('contest_entry_missing', 404);
      }
      if (verified) this.sql.exec('INSERT OR IGNORE INTO contest_verified VALUES (?, ?)', edition, account);
      else this.sql.exec('DELETE FROM contest_verified WHERE edition = ? AND account = ?', edition, account);
    });
  }

  async drawContest(edition, now, checks = null) {
    const code = Array.from(crypto.getRandomValues(new Uint8Array(12)),
      byte => byte.toString(16).padStart(2, '0')).join('').toUpperCase();
    const hash = await digest(code);
    return this.transaction(() => {
      const existing = this.row('SELECT name, delivery FROM contest_winner WHERE edition = ?', edition);
      if (existing) return existing;
      if (checks) {
        // Vérifier la liste dans la même transaction que le tirage.
        const rows = this.sql.exec('SELECT account, instagram FROM contest_entry WHERE edition = ?', edition).toArray();
        if (rows.length !== checks.size || rows.some(row => !checks.has(row.instagram)) ||
            this.row('SELECT 1 FROM contest_verified WHERE edition = ?', edition)) {
          throw new LedgerError('contest_review_required', 409);
        }
        for (const row of rows) {
          if (checks.get(row.instagram) === true) {
            this.sql.exec('INSERT INTO contest_verified VALUES (?, ?)', edition, row.account);
          }
        }
      }
      const winner = this.row(`SELECT e.account, e.email, e.name FROM contest_entry e
        JOIN contest_verified v USING (edition, account)
        LEFT JOIN member m USING (account)
        WHERE e.edition = ? AND COALESCE(m.gift_lifetime, 0) = 0
        ORDER BY RANDOM() LIMIT 1`, edition);
      if (!winner) throw new LedgerError('contest_no_eligible_entries', 409);
      this.sql.exec('INSERT INTO gift_code VALUES (?, 1, NULL, 1)', hash);
      this.sql.exec('INSERT INTO gift_metadata VALUES (?, ?, ?, 1)', hash, now, code.slice(-4));
      this.sql.exec("INSERT INTO contest_winner VALUES (?, ?, ?, ?, ?, ?, 'pending')",
        edition, winner.account, winner.email, winner.name, code.match(/.{4}/g).join('-'), hash);
      return {name: winner.name, delivery: 'pending', ...(checks ? {automatic: true} : {})};
    });
  }

  startContestDelivery(edition) {
    return this.transaction(() => {
      const winner = this.row('SELECT email, code, delivery, account FROM contest_winner WHERE edition = ?', edition);
      if (winner?.delivery !== 'pending') throw new LedgerError('contest_delivery_unavailable', 409);
      this.sql.exec("UPDATE contest_winner SET delivery = 'sending' WHERE edition = ?", edition);
      return winner;
    });
  }

  finishContestDelivery(edition, sent) {
    this.sql.exec(`UPDATE contest_winner SET delivery = ?, code = CASE WHEN ? THEN '' ELSE code END
      WHERE edition = ? AND delivery = 'sending'`, sent ? 'sent' : 'review', Number(sent), edition);
  }

  erase(account) {
    this.transaction(() => {
      if (this.row("SELECT 1 FROM stripe_subscription WHERE account = ? AND status NOT IN ('canceled', 'incomplete_expired') LIMIT 1", account)) {
        throw new LedgerError('stripe_subscription_pending', 409);
      }
      this.sql.exec('INSERT OR IGNORE INTO erased_member VALUES (?)', account);
      this.sql.exec('DELETE FROM stripe_billing_details WHERE id IN (SELECT id FROM stripe_subscription WHERE account = ?)', account);
      // Keep global event fingerprints so old confirmations cannot reward a new account.
      this.sql.exec("UPDATE ad_reward SET account = '' WHERE account = ?", account);
      this.sql.exec("UPDATE gift_code SET uses_left = 0 WHERE hash IN (SELECT hash FROM contest_winner WHERE account = ?)", account);
      this.sql.exec("UPDATE contest_winner SET account = '', email = '', name = '', code = '', delivery = 'removed' WHERE account = ?", account);
      for (const table of ['contest_verified', 'member', 'gift_use', 'gift_use_metadata', 'stripe_customer', 'stripe_checkout', 'stripe_checkout_session', 'stripe_subscription',
        'stripe_billing_check', 'credit_entry', 'credit_access', 'preview_ad', 'request_limit',
        'contest_entry', 'trip_result', 'extra_alert', 'extra_alert_delivery']) {
        this.sql.exec('DELETE FROM ' + table + ' WHERE account = ?', account);
      }
    });
  }

  isErased(account) {
    return Boolean(this.row('SELECT 1 FROM erased_member WHERE account = ?', account));
  }

  debit(account, credits, reason, now) {
    const updated = this.row('UPDATE member SET credits = credits - ? WHERE account = ? AND credits >= ? RETURNING account',
      credits, account, credits);
    if (!updated) throw new LedgerError('credits_insufficient', 409);
    this.creditEntry(account, -credits, reason, now);
  }

  limit(account, bucket, now, maximum, duration) {
    if (this.isErased(account)) throw new LedgerError('account_erased', 410);
    const expires = (Math.floor(now / duration) + 1) * duration;
    const allowed = this.row(`INSERT INTO request_limit VALUES (?, ?, ?, 1)
      ON CONFLICT(account, bucket) DO UPDATE SET expires = excluded.expires,
        count = CASE WHEN request_limit.expires <= ? THEN 1 ELSE request_limit.count + 1 END
      WHERE request_limit.expires <= ? OR request_limit.count < ?
      RETURNING count`, account, bucket, expires, now, now, maximum);
    if (!allowed) throw new LedgerError('rate_limited', 429);
    if (allowed.count === 1) {
      this.sql.exec(`DELETE FROM request_limit WHERE (account, bucket) IN
        (SELECT account, bucket FROM request_limit WHERE expires <= ? LIMIT 32)`, now);
    }
  }

  tripResult(account, comparison, params, now) {
    operationId(comparison);
    const row = this.row('SELECT * FROM trip_result WHERE account = ? AND comparison = ?', account, comparison);
    if (!row) return null;
    if (row.expires <= now) return null;
    if (row.params !== params) throw new LedgerError('operation_invalid', 409);
    return JSON.parse(row.result);
  }

  availableTrip(account, params, now) {
    const row = this.row('SELECT result FROM trip_result WHERE account = ? AND params = ? AND expires > ? ORDER BY expires DESC LIMIT 1', account, params, now);
    return row ? JSON.parse(row.result) : null;
  }

  saveTripResult(account, comparison, params, result, now, created, confirmed) {
    return this.transaction(() => {
      const existing = this.tripResult(account, comparison, params, now) || this.availableTrip(account, params, now);
      if (existing) return existing;
      const state = this.status(account, now, created);
      if (!this.freeAccess && !state.plus.active) {
        if (!confirmed) throw new LedgerError('confirmation_required', 409);
        this.debit(account, 1, 'trip', now);
      }
      this.sql.exec('DELETE FROM trip_result WHERE expires <= ?', now);
      this.sql.exec('INSERT INTO trip_result VALUES (?, ?, ?, ?, ?)',
        account, comparison, params, JSON.stringify(result), now + 86400000);
      return result;
    });
  }

  alerts(account, now, created, preview = false) {
    const state = this.status(account, now, created);
    return this.sql.exec('SELECT * FROM extra_alert WHERE account = ? AND removed = 0 ORDER BY id', account)
      .toArray().map(row => {
        const {sub, ...settings} = JSON.parse(row.data);
        const previewMode = typeof preview === 'function' ? preview(settings.country || 'france') : preview;
        return {...settings, id: row.id, until: row.until, paused: !!row.paused,
          active: this.isAlertActive(row, now, state.plus.active) && (previewMode || !!sub),
          needsNotifications: !previewMode && !sub};
      });
  }

  isAlertActive(row, now, plusActive) {
    return !row.paused && (row.activated || plusActive || row.until > now);
  }

  findAlert(account, id, required = true) {
    const row = this.row('SELECT * FROM extra_alert WHERE account = ? AND id = ? AND removed = 0', account, id);
    if (!row && required) throw new LedgerError('extra_alert_missing', 404);
    return row;
  }

  checkAlertSettings(account, id, settings, checkLimit = false) {
    const current = this.sql.exec('SELECT data FROM extra_alert WHERE account = ? AND id != ? AND removed = 0', account, id).toArray();
    if (checkLimit && current.length >= EXTRA_ALERT_LIMIT) throw new LedgerError('extra_alert_limit', 409);
    if (current.some(row => {
      const other = JSON.parse(row.data);
      return (other.country || 'france') === (settings.country || 'france') &&
        ['lat', 'lon', 'carburant', 'rayon', 'seuil'].every(key => other[key] === settings[key]);
    })) throw new LedgerError('extra_alert_duplicate', 409);
  }

  addAlert(account, id, value, now, created, confirmed, preview = false) {
    operationId(id);
    return this.transaction(() => {
      const existing = this.row('SELECT removed FROM extra_alert WHERE account = ? AND id = ?', account, id);
      if (existing?.removed) throw new LedgerError('extra_alert_missing', 404);
      if (existing) return;
      const settings = extraAlert(value, {preview});
      this.checkAlertSettings(account, id, settings, true);
      const state = this.status(account, now, created);
      if (!this.freeAccess && !state.plus.active) {
        if (!confirmed) throw new LedgerError('confirmation_required', 409);
        this.debit(account, 1, 'alert', now);
      }
      this.sql.exec('INSERT INTO extra_alert(account, id, data, activated) VALUES (?, ?, ?, 1)',
        account, id, JSON.stringify(settings));
    });
  }

  importLegacyAlert(account, id, value) {
    operationId(id);
    return this.transaction(() => {
      if (this.isErased(account)) throw new LedgerError('account_erased', 410);
      const existing = this.row('SELECT removed FROM extra_alert WHERE account = ? AND id = ?', account, id);
      if (existing) return !existing.removed;
      const settings = extraAlert(value, {preview: true, legacyThreshold: 8});
      this.checkAlertSettings(account, id, settings, true);
      // No credit use and no old push credentials. The verified owner can
      // explicitly reactivate with a new subscription later.
      this.sql.exec('INSERT INTO extra_alert(account, id, data, activated, paused) VALUES (?, ?, ?, 1, 1)',
        account, id, JSON.stringify(settings));
      return true;
    });
  }

  removeLegacyAlert(account, id) {
    operationId(id);
    this.transaction(() => {
      // An interrupted import cannot resurrect a previously removed alert.
      this.sql.exec("INSERT OR IGNORE INTO extra_alert(account, id, data, removed, paused) VALUES (?, ?, '{}', 1, 1)",
        account, id);
      this.removeAlert(account, id);
    });
  }

  editAlert(account, id, value, preview = false) {
    operationId(id);
    return this.transaction(() => {
      const previous = JSON.parse(this.findAlert(account, id).data);
      if ((value?.country || 'france') !== (previous.country || 'france')) throw new LedgerError('extra_alert_invalid');
      const settings = extraAlert({...value, sub: value?.sub ?? previous.sub},
        {preview: preview || !previous.sub && !value?.sub, legacyThreshold: previous.seuil});
      if (preview && previous.sub) settings.sub = previous.sub;
      this.checkAlertSettings(account, id, settings);
      this.sql.exec('UPDATE extra_alert SET data = ? WHERE account = ? AND id = ?',
        JSON.stringify(settings), account, id);
    });
  }

  setAlertActive(account, id, active, sub, preview = false) {
    operationId(id);
    if (typeof active !== 'boolean') throw new LedgerError('extra_alert_invalid');
    return this.transaction(() => {
      const row = this.findAlert(account, id);
      if (!active) {
        this.sql.exec('UPDATE extra_alert SET paused = 1 WHERE account = ? AND id = ?', account, id);
        return;
      }
      const settings = JSON.parse(row.data);
      if (!preview) settings.sub = alertSubscription(sub ?? settings.sub);
      this.sql.exec('UPDATE extra_alert SET data = ?, paused = 0, activated = 1, until = NULL WHERE account = ? AND id = ?',
        JSON.stringify(settings), account, id);
    });
  }

  detachAlertSubscription(account, id, endpoint) {
    operationId(id);
    return this.transaction(() => {
      const row = this.row('SELECT data FROM extra_alert WHERE account = ? AND id = ? AND removed = 0', account, id);
      if (!row) return;
      const {sub, ...settings} = JSON.parse(row.data);
      if (!sub || sub.endpoint !== endpoint) return;
      this.sql.exec('UPDATE extra_alert SET data = ? WHERE account = ? AND id = ?', JSON.stringify(settings), account, id);
    });
  }

  removeAlert(account, id) {
    operationId(id);
    this.sql.exec("UPDATE extra_alert SET removed = 1, data = '{}', until = NULL WHERE account = ? AND id = ?", account, id);
  }

  scheduledAlerts(after, now) {
    const rows = this.sql.exec(`SELECT account, id, data, until, activated, paused FROM extra_alert
      WHERE removed = 0 AND paused = 0 AND (account || ':' || id) > ? ORDER BY account || ':' || id LIMIT 100`, after)
      .toArray();
    return {
      alerts: rows.filter(row => this.isAlertActive(row, now, this.access(row.account, now).active))
        .map(row => ({account: row.account, id: row.id, ...JSON.parse(row.data)})).filter(alert => alert.sub),
      cursor: rows.length === 100 ? rows.at(-1).account + ':' + rows.at(-1).id : null,
    };
  }

  reserveAlertDelivery(account, id, now, endpoint) {
    operationId(id);
    return this.transaction(() => {
      const row = this.row('SELECT data, until, activated, paused FROM extra_alert WHERE account = ? AND id = ? AND removed = 0', account, id);
      if (!row || !this.isAlertActive(row, now, this.access(account, now).active)) return false;
      if (!endpoint || JSON.parse(row.data).sub?.endpoint !== endpoint) return false;
      const day = parisDate.format(now);
      return !!this.row(`INSERT INTO extra_alert_delivery VALUES (?, ?, ?)
        ON CONFLICT(account, id) DO UPDATE SET day = excluded.day WHERE day < excluded.day RETURNING id`, account, id, day);
    });
  }

  customer(account) {
    return this.row('SELECT customer FROM stripe_customer WHERE account = ?', account)?.customer;
  }

  subscriptionRecord(id) {
    return this.row(`SELECT s.account, d.plan, d.period_end FROM stripe_subscription s
      LEFT JOIN stripe_billing_details d ON d.id = s.id WHERE s.id = ?`, id);
  }

  hasOpenSubscription(account) {
    return !!this.row(`SELECT 1 FROM stripe_subscription
      WHERE account = ? AND status IN ('active', 'past_due', 'unpaid', 'trialing', 'paused') LIMIT 1`, account);
  }

  hasPendingCheckout(account, now) {
    return !!this.row('SELECT 1 FROM stripe_checkout WHERE account = ? AND expires > ?', account, now);
  }

  async withCheckoutLock(account, operation) {
    if (this.checkoutLocks.has(account)) throw new LedgerError('billing_in_progress', 409);
    this.checkoutLocks.add(account);
    try { return await operation(); }
    finally { this.checkoutLocks.delete(account); }
  }

  billingDetails(account) {
    const row = this.row(`SELECT s.status, s.paid_until, d.plan, d.period_end, d.cancel_at_period_end
      FROM stripe_subscription s LEFT JOIN stripe_billing_details d ON d.id = s.id
      WHERE s.account = ? ORDER BY
      CASE WHEN s.status IN ('active', 'past_due', 'unpaid', 'trialing', 'paused') THEN 0 ELSE 1 END,
      s.paid_until DESC, d.period_end DESC LIMIT 1`, account);
    return row ? {status: row.status, plan: row.plan, periodEnd: row.period_end,
      paidUntil: row.paid_until || null, cancelAtPeriodEnd: row.cancel_at_period_end === 1} : null;
  }

  refreshBilling(account, now, update) {
    if (this.isErased(account)) return;
    const running = this.billingRefreshes.get(account);
    if (running) return running;
    const previous = this.row('SELECT checked FROM stripe_billing_check WHERE account = ?', account);
    if (previous && now - previous.checked < 8000) return;
    this.sql.exec('INSERT OR REPLACE INTO stripe_billing_check VALUES (?, ?)', account, now);
    const pending = Promise.resolve().then(update).finally(() => this.billingRefreshes.delete(account));
    this.billingRefreshes.set(account, pending);
    return pending;
  }

  saveCustomer(account, customer) {
    if (this.isErased(account)) throw new LedgerError('account_erased', 410);
    if (!/^cus_[a-zA-Z0-9]+$/.test(customer || '')) throw new LedgerError('billing_unavailable', 503);
    this.sql.exec('INSERT OR IGNORE INTO stripe_customer VALUES (?, ?)', account, customer);
    const saved = this.customer(account);
    if (!saved) throw new LedgerError('billing_unavailable', 503);
    return saved;
  }

  checkoutAttempt(account, plan, now) {
    if (this.isErased(account)) throw new LedgerError('account_erased', 410);
    const current = this.row('SELECT * FROM stripe_checkout WHERE account = ?', account);
    if (current?.expires > now) {
      if (current.plan !== plan) throw new LedgerError('checkout_other_plan_pending', 409);
      return {key: current.attempt, expires: current.expires};
    }
    // Stripe requires at least thirty minutes of validity when the session is created.
    const expires = now + 60 * 60 * 1000;
    // Older unexpired attempts must retry with the exact Stripe parameters used at creation.
    const key = 'v2-' + crypto.randomUUID();
    this.sql.exec('INSERT OR REPLACE INTO stripe_checkout VALUES (?, ?, ?, ?)', account, key, plan, expires);
    return {key, expires};
  }

  rememberCheckoutSession(account, key, sessionId) {
    if (!/^cs_test_[a-zA-Z0-9]+$/.test(sessionId || '')) return;
    this.sql.exec(`INSERT OR REPLACE INTO stripe_checkout_session (account, attempt, session_id)
      SELECT account, attempt, ? FROM stripe_checkout WHERE account = ? AND attempt = ?`, sessionId, account, key);
  }

  completeCheckoutSession(session) {
    const account = session.client_reference_id;
    const key = session.metadata?.carburantradar_attempt;
    if (session.object !== 'checkout.session' || session.status !== 'complete' || session.livemode !== false ||
        typeof account !== 'string' || typeof key !== 'string' || typeof session.id !== 'string' ||
        typeof session.customer !== 'string' || typeof session.subscription !== 'string') return;
    this.transaction(() => {
      const completed = this.row(`DELETE FROM stripe_checkout WHERE account = ? AND attempt = ?
        AND EXISTS (SELECT 1 FROM stripe_checkout_session WHERE account = ? AND attempt = ? AND session_id = ?)
        AND EXISTS (SELECT 1 FROM stripe_customer WHERE account = ? AND customer = ?)
        AND EXISTS (SELECT 1 FROM stripe_subscription WHERE account = ? AND id = ?)
        RETURNING account`, account, key, account, key, session.id, account, session.customer, account, session.subscription);
      if (completed) this.sql.exec('DELETE FROM stripe_checkout_session WHERE account = ? AND attempt = ?', account, key);
    });
  }

  async syncSubscription(id, update) {
    const previous = this.subscriptionUpdates.get(id) || Promise.resolve();
    const pending = previous.catch(() => {}).then(update);
    this.subscriptionUpdates.set(id, pending);
    try { return await pending; }
    finally {
      if (this.subscriptionUpdates.get(id) === pending) this.subscriptionUpdates.delete(id);
    }
  }

  hasStripeEvent(event) {
    return !!this.row('SELECT 1 FROM stripe_event WHERE id = ? AND applied = 1', event);
  }

  saveStripeSubscription(id, account, {until, status, plan, periodEnd, cancelAtPeriodEnd, renewalPending}, event, now) {
    this.transaction(() => {
      if (this.isErased(account)) return;
      if (event) {
        // Les écritures d’index font partie de rowsWritten dans Cloudflare.
        const applied = this.row(`INSERT INTO stripe_event (id, received, applied) VALUES (?, ?, 1)
          ON CONFLICT(id) DO UPDATE SET applied = 1, received = excluded.received
          WHERE applied = 0 RETURNING id`, event, now);
        if (!applied) return;
        this.sql.exec('DELETE FROM stripe_event WHERE received < ?', now - 31 * 86400000);
      }
      const prior = this.row(`SELECT s.paid_until, d.plan FROM stripe_subscription s
        LEFT JOIN stripe_billing_details d ON d.id = s.id WHERE s.id = ? AND s.account = ?`, id, account);
      const previous = prior?.paid_until || 0;
      const paidUntil = status === 'past_due' ? Math.min(previous, until) : until;
      const grace = renewalPending && prior?.plan === plan && previous > 0 && periodEnd > previous &&
        now < previous + renewalGraceMs ? previous + renewalGraceMs : 0;
      this.sql.exec(`INSERT OR REPLACE INTO stripe_subscription (id, account, paid_until, status, grace_until)
        VALUES (?, ?, ?, ?, ?)`, id, account, paidUntil, status, grace);
      this.sql.exec('INSERT OR REPLACE INTO stripe_billing_details VALUES (?, ?, ?, ?)', id, plan, periodEnd, cancelAtPeriodEnd ? 1 : 0);
    });
  }

  claim(account, now, created) {
    return this.transaction(() => {
      this.member(account, now, created);
      const claimed = !!this.row(
        'UPDATE member SET credits = credits + 1, last_claim_at = ? WHERE account = ? AND (last_claim_at IS NULL OR last_claim_at <= ?) RETURNING account',
        now, account, now - dayMs,
      );
      if (claimed) this.creditEntry(account, 1, 'daily', now);
      return {...this.status(account, now), claimed};
    });
  }

  radar(account, now) {
    const expires = this.row("SELECT expires FROM credit_access WHERE account = ? AND feature = 'radar'", account)?.expires;
    return {expires: expires > now ? expires : null};
  }

  checkRadar(account, now, created, activate) {
    const state = this.status(account, now, created);
    if (this.freeAccess || state.plus.active || this.radar(account, now).expires) return state;
    if (!activate) throw new LedgerError('radar_activation_required', 409);
    if (state.credits < 1) throw new LedgerError('credits_insufficient', 409);
    return state;
  }

  completeRadar(account, now, created, activate, usable) {
    this.transaction(() => {
      const state = this.checkRadar(account, now, created, activate);
      if (this.freeAccess || !usable || state.plus.active || this.radar(account, now).expires) return;
      this.debit(account, 1, 'radar', now);
      this.sql.exec('INSERT OR REPLACE INTO credit_access VALUES (?, ?, ?)', account, 'radar', now + 600000);
    });
  }

  analysis(account, now) {
    const expires = this.row('SELECT expires FROM credit_access WHERE account = ? AND feature = ?', account, 'analysis')?.expires;
    return {unlocked: Boolean(expires > now), expires: expires > now ? expires : null};
  }

  unlockAnalysis(account, now, created) {
    return this.transaction(() => {
      const state = this.status(account, now, created);
      const access = this.analysis(account, now);
      if (this.freeAccess || state.plus.active || access.unlocked) return;
      this.debit(account, 1, 'analysis', now);
      const expires = now + 86400000;
      this.sql.exec('INSERT OR REPLACE INTO credit_access VALUES (?, ?, ?)', account, 'analysis', expires);
    });
  }

  reward(account, event, now, created) {
    if (typeof event !== 'string' || event.startsWith('preview:') || !/^[a-zA-Z0-9._:-]{1,160}$/.test(event)) {
      throw new LedgerError('reward_invalid');
    }
    return this.transaction(() => {
      if (this.row('SELECT 1 FROM ad_reward WHERE event = ?', event)) {
        return {...this.status(account, now, created), rewarded: false};
      }
      this.grantReward(account, event, now, created, 'reward');
      return {...this.status(account, now, created), rewarded: true};
    });
  }

  grantReward(account, event, now, created, reason) {
    if (!this.previewRewards(account, now).remaining) throw new LedgerError('reward_limit', 409);
    this.member(account, now, created);
    this.sql.exec('INSERT INTO ad_reward VALUES (?, ?)', event, account);
    this.sql.exec('UPDATE member SET credits = credits + 1 WHERE account = ?', account);
    this.creditEntry(account, 1, reason, now);
  }

  previewRewards(account, now) {
    const row = this.row(`SELECT COUNT(*) AS count FROM credit_entry
      WHERE account = ? AND reason IN ('reward', 'preview_reward') AND time > ?`, account, now - rewardWindowMs);
    const remaining = Math.max(0, rewardLimit - row.count);
    const next = remaining === 0 ? this.row(`SELECT time FROM credit_entry
      WHERE account = ? AND reason IN ('reward', 'preview_reward') AND time > ? ORDER BY time LIMIT 1 OFFSET ?`,
      account, now - rewardWindowMs, row.count - rewardLimit)?.time : null;
    return {mode: 'simulation', limit: rewardLimit, remaining, nextAt: next == null ? null : next + rewardWindowMs};
  }

  startPreviewAd(account, now) {
    return this.transaction(() => {
      if (!this.previewRewards(account, now).remaining) throw new LedgerError('reward_limit', 409);
      const id = crypto.randomUUID();
      const ready = now + 1500;
      this.sql.exec('INSERT OR REPLACE INTO preview_ad VALUES (?, ?, ?, ?)', account, id, ready, now + 120000);
      return {id};
    });
  }

  finishPreviewAd(account, id, now, created) {
    operationId(id);
    return this.transaction(() => {
      const event = 'preview:' + id;
      if (this.row('SELECT 1 FROM ad_reward WHERE event = ? AND account = ?', event, account)) return false;
      const run = this.row('SELECT ready, expires FROM preview_ad WHERE account = ? AND id = ?', account, id);
      if (!run || now < run.ready || now >= run.expires) throw new LedgerError('reward_invalid', 409);
      this.grantReward(account, event, now, created, 'preview_reward');
      this.sql.exec('DELETE FROM preview_ad WHERE account = ?', account);
      return true;
    });
  }

  async issue({months, deadline = null, maxUses}, now) {
    if (![1, 6, 12, null].includes(months) || !Number.isSafeInteger(maxUses) || maxUses < 1 || maxUses > 10000 ||
        (deadline !== null && (!Number.isSafeInteger(deadline) || deadline <= now || deadline > 253402300799999))) {
      throw new LedgerError('gift_settings_invalid');
    }
    const bytes = crypto.getRandomValues(new Uint8Array(12));
    const code = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('').toUpperCase();
    const hash = await digest(code);
    this.transaction(() => {
      this.sql.exec('INSERT INTO gift_code VALUES (?, ?, ?, ?)', hash, months, deadline, maxUses);
      this.sql.exec('INSERT INTO gift_metadata VALUES (?, ?, ?, ?)', hash, now, code.slice(-4), maxUses);
    });
    return {code: code.match(/.{4}/g).join('-'), months, deadline, maxUses};
  }

  deleteGift(id, usesLeft, now) {
    return this.transaction(() => {
      if (this.row('SELECT 1 FROM contest_winner WHERE hash = ?', id)) throw new LedgerError('gift_protected', 409);
      const gift = this.row('SELECT uses_left FROM gift_code WHERE hash = ?', id);
      if (!gift || this.row('SELECT 1 FROM gift_removed WHERE hash = ?', id)) throw new LedgerError('code_invalid', 404);
      if (gift.uses_left !== usesLeft) throw new LedgerError('gift_changed', 409);
      this.sql.exec('UPDATE gift_code SET uses_left = 0 WHERE hash = ?', id);
      this.sql.exec('INSERT INTO gift_removed VALUES (?, ?)', id, now);
      return {removed:true};
    });
  }

  adminGifts(offset) {
    const records = this.sql.exec(`SELECT code.hash AS id, code.months, code.deadline, code.uses_left AS usesLeft,
      metadata.created, metadata.label, metadata.max_uses AS maxUses
      , EXISTS(SELECT 1 FROM contest_winner w WHERE w.hash = code.hash) AS contest
      FROM gift_code code LEFT JOIN gift_metadata metadata USING (hash)
      WHERE NOT EXISTS (SELECT 1 FROM gift_removed r WHERE r.hash = code.hash)
      ORDER BY metadata.created DESC, code.hash LIMIT 21 OFFSET ?`, offset).toArray();
    return {codes: records.slice(0, 20), next: records.length > 20 ? offset + 20 : null};
  }

  adminGiftUses(id, offset) {
    if (!this.row('SELECT 1 FROM gift_code WHERE hash = ?', id)) throw new LedgerError('code_invalid', 404);
    const records = this.sql.exec(`SELECT metadata.email, metadata.used
      FROM gift_use LEFT JOIN gift_use_metadata metadata USING (hash, account)
      WHERE gift_use.hash = ? ORDER BY metadata.used DESC, gift_use.account LIMIT 21 OFFSET ?`, id, offset).toArray();
    return {uses: records.slice(0, 20), next: records.length > 20 ? offset + 20 : null};
  }

  gift(hash, account, now) {
    const code = this.row('SELECT * FROM gift_code WHERE hash = ?', hash);
    if (!code) throw new LedgerError('code_invalid', 404);
    const winner = this.row('SELECT account FROM contest_winner WHERE hash = ?', hash);
    if (winner && !winner.account.startsWith('ig:') && winner.account !== account) throw new LedgerError('code_invalid', 404);
    if (this.row('SELECT 1 FROM gift_use WHERE hash = ? AND account = ?', hash, account)) {
      throw new LedgerError('code_used', 409);
    }
    if (code.deadline !== null && code.deadline <= now) throw new LedgerError('code_expired', 409);
    if (code.uses_left < 1) throw new LedgerError('code_used_up', 409);
    const member = this.row('SELECT gift_lifetime, gift_until FROM member WHERE account = ?', account);
    if (member?.gift_lifetime) throw new LedgerError('plus_lifetime_already_active', 409);
    const start = Math.max(member?.gift_until ?? now, now);
    return {months: code.months, lifetime: code.months === null, until: code.months === null ? null : plusMonths(start, code.months)};
  }

  async preview(account, value, now) {
    return this.gift(await digest(normalizedCode(value)), account, now);
  }

  async redeem(account, value, now, created, email) {
    const hash = await digest(normalizedCode(value));
    return this.transaction(() => {
      const gift = this.gift(hash, account, now);
      this.member(account, now, created);
      this.sql.exec('INSERT INTO gift_use VALUES (?, ?)', hash, account);
      if (typeof email === 'string' && email.length <= 254) {
        this.sql.exec('INSERT INTO gift_use_metadata VALUES (?, ?, ?, ?)', hash, account, email, now);
      }
      this.sql.exec('UPDATE gift_code SET uses_left = uses_left - 1 WHERE hash = ?', hash);
      this.sql.exec('UPDATE member SET gift_until = ?, gift_lifetime = ? WHERE account = ?', gift.until, Number(gift.lifetime), account);
      return this.status(account, now);
    });
  }
}
