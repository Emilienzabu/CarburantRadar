import {legacyProfile} from './legacy-accounts.mjs';
import {accountIdentity} from './proxy.mjs';
import {alertSubscription, extraAlert} from './features.mjs';
import {historicalCountry} from './country-profile.mjs';

const encoder = new TextEncoder();
const hex = bytes => Array.from(new Uint8Array(bytes), v => v.toString(16).padStart(2, '0')).join('');
const sha = async value => hex(await crypto.subtle.digest('SHA-256', encoder.encode(value)));
const emailValid = email => typeof email === 'string' && email.length <= 254 && email === email.trim().toLowerCase() &&
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
const keyValid = key => typeof key === 'string' && /^sub_\d+_[a-z0-9]{1,80}$/i.test(key);
const referenceValid = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
const secretValid = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const nowDefault = () => Date.now();
async function alertFingerprint(raw) {
  try {
    const record = JSON.parse(raw);
    if (!record || Array.isArray(record) || typeof record !== 'object') return null;
    // The existing cron rewrites price history without changing alert ownership or settings.
    const {historique, ...settings} = record;
    const stable = Object.fromEntries(Object.keys(settings).sort().map(key => [key, settings[key]]));
    return sha('legacy-alert-v2:' + JSON.stringify(stable));
  } catch {
    return null;
  }
}

async function matchesAlertFingerprint(raw, fingerprint) {
  return await alertFingerprint(raw) === fingerprint || await sha(raw) === fingerprint;
}


// This registry is a separate, private, durable database. Never roll it back
// with a data snapshot. Its key must survive at least as long as all backups.
export class LegacyRegistry {
  constructor(storage, {users, subscriptions, stats, secret, adminActivity = false, adminActivityHistory = false, now = nowDefault}) {
    if (!secretValid(secret)) throw new Error('Migration registry unavailable');
    this.storage = storage;
    this.sql = storage.sql;
    this.users = users;
    this.subscriptions = subscriptions;
    this.stats = stats;
    this.adminActivity = adminActivity;
    this.adminActivityHistory = adminActivityHistory;
    this.secret = secret;
    this.now = now;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS legacy_claim (email_key TEXT PRIMARY KEY, fingerprint TEXT NOT NULL,
        proof TEXT NOT NULL, evidence TEXT NOT NULL, expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS owner_review (id TEXT PRIMARY KEY, email_key TEXT NOT NULL, state TEXT NOT NULL,
        kind TEXT NOT NULL, parent TEXT, proof_class TEXT, evidence TEXT, reviewer TEXT, expires INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS owner_review_email ON owner_review(email_key);
      CREATE TABLE IF NOT EXISTS reserved_email (email_key TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS migration_state (name TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS retired_email (email_key TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS retired_account (account_key TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS retired_push (push_key TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS restore_target (namespace_id TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS owned_push (key TEXT PRIMARY KEY, email_key TEXT NOT NULL,
        account_key TEXT NOT NULL, fingerprint TEXT NOT NULL, names TEXT);
      CREATE INDEX IF NOT EXISTS owned_push_email ON owned_push(email_key);
      CREATE TABLE IF NOT EXISTS erasure_progress (account_key TEXT PRIMARY KEY, cursor TEXT, done INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS migration_limit (key TEXT PRIMARY KEY, until INTEGER NOT NULL, count INTEGER NOT NULL);
    `);
  }
  row(query, ...params) { return this.sql.exec(query, ...params).toArray()[0]; }

  // KV.list() is eventually consistent. The trusted operator supplies the
  // immutable namespace IDs; reserve each separately in this independent
  // registry BEFORE any attempted write. Never release a reservation, even
  // if the restore fails or is interrupted, and never restore this registry.
  reserveRestoreTargets(ids) {
    if (!Array.isArray(ids) || ids.length !== 2 || new Set(ids).size !== 2 ||
        !ids.every(id => typeof id === 'string' && /^[a-f0-9]{32}$/.test(id))) return false;
    return this.storage.transactionSync(() => {
      if (ids.some(id => this.row('SELECT 1 FROM restore_target WHERE namespace_id = ?', id))) return false;
      for (const id of ids) this.sql.exec('INSERT INTO restore_target VALUES (?)', id);
      return true;
    });
  }

  async pseudonym(kind, value) {
    const key = await crypto.subtle.importKey('raw', encoder.encode(this.secret),
      {name: 'HMAC', hash: 'SHA-256'}, false, ['sign']);
    return hex(await crypto.subtle.sign('HMAC', key, encoder.encode(kind + ':' + value)));
  }
  async hasAccount(email) {
    if (!emailValid(email)) return true;
    return !!this.row('SELECT 1 FROM retired_email WHERE email_key = ?', await this.pseudonym('email', email));
  }
  async hasAccountIdentity(identity) {
    return !!this.row('SELECT 1 FROM retired_account WHERE account_key = ?', identity);
  }
  // Freeze historical writes before beginning this private, paginated
  // inventory. The registration gate remains closed until it completes.
  async inventoryStep() {
    const state = this.row("SELECT value FROM migration_state WHERE name = 'inventory'")?.value;
    if (state === 'complete') return true;
    const page = await this.users.list({prefix: 'user:', limit: 20, ...(state && {cursor: state})});
    const keys = [];
    for (const {name} of page.keys) {
      const email = name.slice(5);
      if (!name.startsWith('user:') || !emailValid(email)) throw new Error('Review legacy account key before continuing');
      keys.push(await this.pseudonym('email', email));
    }
    if (!page.list_complete && (!page.cursor || page.cursor === state || page.cursor === 'complete')) throw new Error('Incomplete legacy inventory');
    return this.storage.transactionSync(() => {
      const current = this.row("SELECT value FROM migration_state WHERE name = 'inventory'")?.value;
      if (current !== state) return current === 'complete';
      for (const key of keys) this.sql.exec('INSERT OR IGNORE INTO reserved_email VALUES (?)', key);
      this.sql.exec("INSERT OR REPLACE INTO migration_state VALUES ('inventory', ?)", page.list_complete ? 'complete' : page.cursor);
      return page.list_complete;
    });
  }
  inventoryReady() {
    return this.row("SELECT value FROM migration_state WHERE name = 'inventory'")?.value === 'complete';
  }

  async signupAllowed(email) {
    if (!emailValid(email) || !this.inventoryReady()) return false;
    const key = await this.pseudonym('email', email);
    return !this.row('SELECT 1 FROM reserved_email WHERE email_key = ?', key) ||
      !!this.row('SELECT 1 FROM retired_email WHERE email_key = ?', key);
  }
  async hasPushKey(key) {
    if (!keyValid(key)) return true;
    return !!this.row('SELECT 1 FROM retired_push WHERE push_key = ?', await this.pseudonym('push', key));
  }
  async limit(bucket, value, max, interval = 900000) {
    const key = await this.pseudonym(bucket, value);
    const now = this.now();
    return this.storage.transactionSync(() => {
      this.sql.exec('DELETE FROM migration_limit WHERE rowid IN (SELECT rowid FROM migration_limit WHERE until <= ? LIMIT 16)', now);
      return !!this.row(`INSERT INTO migration_limit VALUES (?, ?, 1) ON CONFLICT(key) DO UPDATE SET
        count = CASE WHEN until <= ? THEN 1 ELSE count + 1 END,
        until = CASE WHEN until <= ? THEN excluded.until ELSE until END
        WHERE until <= ? OR count < ? RETURNING count`, key, now + interval, now, now, now, max);
    });
  }
  dailyUid(uid, day) { return this.pseudonym('daily-uid', day + ':' + uid); }
  // Public requests create a reference only. They do not disclose whether
  // an old account exists, store evidence files or authorize migration.
  async requestReview(email, kind = 'review', parent = null) {
    if (!emailValid(email) || !['review', 'appeal'].includes(kind)) throw new Error('Invalid review request');
    const emailKey = await this.pseudonym('email', email);
    const id = crypto.randomUUID();
    const now = this.now();
    this.sql.exec('DELETE FROM owner_review WHERE expires <= ?', now);
    let related = kind === 'appeal' && referenceValid(parent) ?
      this.row("SELECT id FROM owner_review WHERE id = ? AND email_key = ? AND state = 'rejected'", parent, emailKey) : null;
    if (kind === 'review') {
      // Resubmitting the ordinary form cannot sidestep independent review
      // after a refusal. The HTTP response remains equally generic.
      related = this.row("SELECT id FROM owner_review WHERE email_key = ? AND state='rejected' ORDER BY expires DESC, rowid DESC LIMIT 1", emailKey);
      if (related) kind = 'appeal';
    }
    this.sql.exec('INSERT INTO owner_review(id,email_key,state,kind,parent,expires) VALUES (?, ?, ?, ?, ?, ?)',
      id, emailKey, 'pending', kind, related?.id ?? null, now + 30 * 86400000);
    return id;
  }

  // A trusted reviewer attests that independent, pre-existing evidence has
  // been checked outside this system. No screenshots, personal identifiers,
  // passwords or legacy session tokens are retained here. A second reviewer
  // is required for an appeal linked to a prior refusal.
  async resolveReview(email, id, {decision, proofClass, evidence, reviewer} = {}) {
    if (!emailValid(email) || !referenceValid(id) || !referenceValid(reviewer) ||
        !['approved', 'rejected'].includes(decision)) return false;
    if (decision === 'approved' && (!['verified_device_control', 'documented_prior_control'].includes(proofClass) ||
        !referenceValid(evidence))) return false;
    const emailKey = await this.pseudonym('email', email);
    return this.storage.transactionSync(() => {
      const review = this.row("SELECT * FROM owner_review WHERE id = ? AND email_key = ? AND state = 'pending' AND expires > ?",
        id, emailKey, this.now());
      if (!review) return false;
      if (review.kind === 'appeal') {
        const previous = review.parent && this.row("SELECT reviewer FROM owner_review WHERE id = ? AND state = 'rejected' AND email_key = ?", review.parent, emailKey);
        if (!previous || previous.reviewer === reviewer) return false;
      }
      if (decision === 'approved' && this.row('SELECT 1 FROM retired_email WHERE email_key = ?', emailKey)) return false;
      this.sql.exec('UPDATE owner_review SET state=?, proof_class=?, evidence=?, reviewer=? WHERE id=?',
        decision, decision === 'approved' ? proofClass : null, decision === 'approved' ? evidence : null, reviewer, id);
      return true;
    });
  }
  async record(email) {
    const raw = await this.users.get('user:' + email);
    if (!raw || raw.length > 32000) throw new Error('Legacy record unavailable');
    const record = JSON.parse(raw);
    const profile = legacyProfile(record, email);
    return {email, cree: profile.created, donnees: JSON.parse(profile.data), fingerprint: await sha(raw)};
  }

  async adminLegacyAccounts(cursor) {
    const page = await this.users.list({prefix: 'user:', limit: 20, ...(cursor && {cursor})});
    const accounts = [];
    for (const {name} of page.keys) {
      const email = name.slice(5);
      if (!emailValid(email) || await this.hasAccount(email)) continue;
      const record = await this.record(email).catch(() => null);
      if (!record || await this.hasAccountIdentity(await accountIdentity(email, record.cree))) continue;
      const country = historicalCountry(record.donnees);
      accounts.push({email, created: record.cree, countries: country ? [country] : []});
    }
    return {accounts, cursor: page.list_complete ? null : page.cursor};
  }

  // Operator only: a reviewed, independent owner proof must exist before
  // issuing this random capability through the verified out-of-band channel.
  // Evidence is an opaque case identifier, not a document, name or password.
  async issueClaim(email, {reviewId, evidence, method} = {}) {
    if (!emailValid(email) || method !== 'independent_review' || !referenceValid(evidence) || await this.hasAccount(email)) {
      throw new Error('Ownership review required');
    }
    const record = await this.record(email);
    const emailKey = await this.pseudonym('email', email);
    if (this.row("SELECT value FROM migration_state WHERE name = 'inventory'")?.value !== 'complete' ||
        !this.row('SELECT 1 FROM reserved_email WHERE email_key = ?', emailKey)) throw new Error('Inventory incomplete');
    if (!referenceValid(reviewId) || !this.row("SELECT 1 FROM owner_review WHERE id = ? AND email_key = ? AND evidence = ? AND state = 'approved' AND expires > ?",
      reviewId, emailKey, evidence, this.now())) throw new Error('Approved independent review required');
    const token = hex(crypto.getRandomValues(new Uint8Array(32)));
    const proof = await sha(token);
    this.storage.transactionSync(() => {
      if (this.row('SELECT 1 FROM retired_email WHERE email_key = ?', emailKey)) throw new Error('Retired account');
      const changed = this.row("UPDATE owner_review SET state='issued' WHERE id=? AND email_key=? AND state='approved' AND expires > ? RETURNING id",
        reviewId, emailKey, this.now());
      if (!changed) throw new Error('Review already used');
      this.sql.exec('INSERT OR REPLACE INTO legacy_claim VALUES (?, ?, ?, ?, ?)',
        emailKey, record.fingerprint, proof, evidence, this.now() + 86400000);
    });
    return token;
  }

  // Claim requires two independent factors: the privately issued capability
  // AND later the fresh e-mail recovery link from Accounts. No profile is sent
  // to the HTTP caller. Re-read the frozen source and fail if it changed.
  async claim(email, token, importAccount) {
    if (!emailValid(email) || !secretValid(token)) return false;
    const emailKey = await this.pseudonym('email', email);
    const proof = await sha(token);
    const record = await this.record(email).catch(() => null);
    const valid = () => !this.row('SELECT 1 FROM retired_email WHERE email_key = ?', emailKey) &&
      this.row('SELECT 1 FROM legacy_claim WHERE email_key = ? AND proof = ? AND fingerprint = ? AND expires > ?',
        emailKey, proof, record?.fingerprint || '', this.now());
    if (!record || !valid()) return false;
    if (!await importAccount(email, record, record.fingerprint)) return false;
    if (!valid()) return false;
    this.sql.exec('DELETE FROM legacy_claim WHERE email_key = ? AND proof = ?', emailKey, proof);
    return true;
  }

  // No legacy push key is accepted from an account as proof of ownership.
  // A private operator verifies the original device independently and attests
  // the specific source record. The record must still match its fingerprint.
  async approvePush(email, created, key, {evidence, method, fingerprint} = {}) {
    if (!emailValid(email) || !Number.isSafeInteger(created) || created <= 0 || !keyValid(key) ||
        method !== 'verified_device_review' || !referenceValid(evidence) || !secretValid(fingerprint)) return false;
    const raw = await this.subscriptions.get(key);
    if (!raw || !await matchesAlertFingerprint(raw, fingerprint)) return false;
    const stableFingerprint = await alertFingerprint(raw);
    if (!stableFingerprint) return false;
    try { alertSubscription(JSON.parse(raw).sub); } catch { return false; }
    const emailKey = await this.pseudonym('email', email);
    const account = await accountIdentity(email, created);
    const pushHash = await this.pseudonym('push', key);
    return this.storage.transactionSync(() => {
      if (this.row('SELECT 1 FROM retired_email WHERE email_key = ?', emailKey) ||
          this.row('SELECT 1 FROM retired_account WHERE account_key = ?', account) ||
          this.row('SELECT 1 FROM retired_push WHERE push_key = ?', pushHash)) return false;
      const assigned = this.row('SELECT account_key, fingerprint FROM owned_push WHERE key = ?', key);
      if (assigned) {
        if (assigned.account_key !== account ||
            ![stableFingerprint, fingerprint].includes(assigned.fingerprint)) return false;
        this.sql.exec('UPDATE owned_push SET fingerprint = ? WHERE key = ?', stableFingerprint, key);
        return true;
      }
      if ((this.row('SELECT COUNT(*) AS n FROM owned_push WHERE email_key = ?', emailKey)?.n || 0) >= 12) return false;
      this.sql.exec('INSERT INTO owned_push VALUES (?, ?, ?, ?, NULL)', key, emailKey, account, stableFingerprint);
      return true;
    });
  }

  async alertTransfer(key) {
    if (!keyValid(key)) return null;
    const owner = this.row('SELECT account_key, fingerprint FROM owned_push WHERE key = ?', key);
    const raw = owner && await this.subscriptions.get(key);
    if (!raw || !await matchesAlertFingerprint(raw, owner.fingerprint) ||
        await this.hasPushKey(key) || await this.hasAccountIdentity(owner.account_key)) return null;
    return {account: owner.account_key, id: await legacyAlertId(key)};
  }

  async verifiedAlert(email, created, key) {
    const account = await accountIdentity(email, created);
    const assigned = this.row('SELECT fingerprint FROM owned_push WHERE key = ? AND account_key = ?', key, account);
    const raw = assigned && await this.subscriptions.get(key);
    if (!raw || !await matchesAlertFingerprint(raw, assigned.fingerprint) || await this.hasPushKey(key) || await this.hasAccountIdentity(account)) return null;
    const old = JSON.parse(raw);
    // Preserve supported parameters exactly. An unsupported legacy radius,
    // fuel or threshold (or ambiguous source) requires review instead of guessing.
    return {id: await legacyAlertId(key), account,
      settings: extraAlert({name: old.name || 'Alerte historique', lat: old.lat, lon: old.lon,
        carburant: old.carburant, rayon: old.rayon ?? 5, seuil: old.seuil ?? 3},
        {preview: true, legacyThreshold: 8})};
  }

  async managePush(identity, key, names, onRemove) {
    if (!identity || !keyValid(key)) return false;
    const account = await accountIdentity(identity.email, identity.created);
    const pushHash = await this.pseudonym('push', key);
    const owned = this.row('SELECT * FROM owned_push WHERE key = ? AND account_key = ?', key, account);
    if (!owned || this.row('SELECT 1 FROM retired_account WHERE account_key = ?', account)) return false;
    const raw = await this.subscriptions.get(key);
    if (raw !== null && !await matchesAlertFingerprint(raw, owned.fingerprint)) return false;
    if (this.row('SELECT 1 FROM retired_account WHERE account_key = ?', account)) return false;
    if (names !== undefined) {
      if (!names || Array.isArray(names) || typeof names !== 'object' || JSON.stringify(names).length > 3000 ||
          !Object.entries(names).every(([id, name]) => /^[a-zA-Z0-9_-]{1,40}$/.test(id) &&
            !['__proto__', 'constructor', 'prototype'].includes(id) && typeof name === 'string' && name.length <= 100)) return false;
      if (this.row('SELECT 1 FROM retired_push WHERE push_key = ?', pushHash)) return false;
      this.sql.exec('UPDATE owned_push SET names = ? WHERE key = ? AND account_key = ?', JSON.stringify(names), key, account);
    } else {
      this.sql.exec('INSERT OR IGNORE INTO retired_push VALUES (?)', pushHash);
      if (onRemove) await onRemove(account, await legacyAlertId(key));
      await this.subscriptions.delete(key);
      this.sql.exec('DELETE FROM owned_push WHERE key = ? AND account_key = ?', key, account);
    }
    return true;
  }

  // Idempotent bounded erasure. Tombstones commit BEFORE external writes.
  // An incomplete scan is retried privately, never by reopening the account.
  async eraseStep(email, created) {
    if (!emailValid(email) || !Number.isSafeInteger(created) || created <= 0) throw new Error('Invalid erasure');
    const emailKey = await this.pseudonym('email', email);
    const account = await accountIdentity(email, created);
    this.storage.transactionSync(() => {
      this.sql.exec('INSERT OR IGNORE INTO retired_email VALUES (?)', emailKey);
      this.sql.exec('INSERT OR IGNORE INTO retired_account VALUES (?)', account);
      this.sql.exec('DELETE FROM legacy_claim WHERE email_key = ?', emailKey);
      this.sql.exec('DELETE FROM owner_review WHERE email_key = ?', emailKey);
      this.sql.exec('INSERT OR IGNORE INTO erasure_progress VALUES (?, NULL, 0)', account);
    });
    const owned = this.sql.exec('SELECT key, fingerprint FROM owned_push WHERE account_key = ? LIMIT 12', account).toArray();
    for (const {key, fingerprint} of owned) {
      const raw = await this.subscriptions.get(key);
      if (raw !== null && !await matchesAlertFingerprint(raw, fingerprint)) throw new Error('Alert source changed; manual review required');
      const hash = await this.pseudonym('push', key);
      this.sql.exec('INSERT OR IGNORE INTO retired_push VALUES (?)', hash);
      await this.subscriptions.delete(key);
      this.sql.exec('DELETE FROM owned_push WHERE key = ? AND email_key = ?', key, emailKey);
    }
    const progress = this.row('SELECT cursor, done FROM erasure_progress WHERE account_key = ?', account);
    if (progress.done) return true;
    const page = await this.users.list({prefix: 'session:', limit: 10, ...(progress.cursor && {cursor: progress.cursor})});
    for (const {name} of page.keys) if (await this.users.get(name) === email) await this.users.delete(name);
    if (!page.list_complete) {
      if (!page.cursor || page.cursor === progress.cursor) throw new Error('Incomplete session inventory');
      this.sql.exec('UPDATE erasure_progress SET cursor = ? WHERE account_key = ?', page.cursor, account);
      return false;
    }
    await this.stats.prepare('DELETE FROM usage_days WHERE email = ?1').bind(email).run();
    if (this.adminActivity) await this.stats.prepare('UPDATE admin_activity SET email = NULL WHERE email = ?1').bind(email).run();
    if (this.adminActivityHistory) await this.stats.prepare('DELETE FROM admin_account_days WHERE email = ?1').bind(email).run();
    await this.users.delete('user:' + email);
    this.sql.exec('UPDATE erasure_progress SET cursor = NULL, done = 1 WHERE account_key = ?', account);
    return true;
  }
}

export const legacyFingerprint = sha;
async function legacyAlertId(key) {
  const id = (await sha('legacy-push:' + key)).slice(0, 32);
  return [id.slice(0, 8), id.slice(8, 12), id.slice(12, 16), id.slice(16, 20), id.slice(20)].join('-');
}
