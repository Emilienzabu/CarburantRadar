import {legacyProfile} from './legacy-accounts.mjs';
import {countryValid, countryProfile, mergeCountryProfile, historicalPending, countryNeedsDecision, adoptHistoricalProfile, initializeBlankCountry} from './country-profile.mjs';

const day = 86400000;
const minute = 60000;
const encoder = new TextEncoder();
const hex = bytes => Array.from(new Uint8Array(bytes), value => value.toString(16).padStart(2, '0')).join('');
const digest = async value => hex(await crypto.subtle.digest('SHA-256', encoder.encode(value)));
const random = size => hex(crypto.getRandomValues(new Uint8Array(size)));
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const validPassword = value => typeof value === 'string' && value.length >= 8 && value.length <= 128;
const validData = value => value && typeof value === 'object' && !Array.isArray(value) && JSON.stringify(value).length <= 16000;
const json = (body, status = 200) => Response.json(body, {status, headers: {'Cache-Control': 'no-store'}});

async function passwordHash(password, salt) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({
    name: 'PBKDF2', hash: 'SHA-256', salt: encoder.encode(salt), iterations: 100000,
  }, key, 256));
}

function equal(a, b) {
  let difference = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return difference === 0;
}

// This handler is reachable only through a Worker binding. The caller supplies
// the trusted client address and implements delivery and external erasure.
export class Accounts {
  constructor(storage, {deliver, notify, erase, isErased, scopedProfiles = false, now = Date.now}) {
    this.storage = storage;
    this.deliver = deliver;
    this.notify = notify;
    this.erase = erase;
    this.isErased = isErased;
    this.scopedProfiles = scopedProfiles;
    this.now = now;
    this.sql = storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS account (email TEXT PRIMARY KEY, password TEXT, salt TEXT, created INTEGER,
        data TEXT, deleting INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS signup (email TEXT PRIMARY KEY, code TEXT, expires INTEGER, tries INTEGER);
      CREATE INDEX IF NOT EXISTS signup_expires ON signup(expires);
      CREATE TABLE IF NOT EXISTS account_link (
        kind TEXT, email TEXT, hash TEXT UNIQUE, expires INTEGER, PRIMARY KEY(kind, email)
      );
      CREATE INDEX IF NOT EXISTS account_link_expires ON account_link(expires);
      CREATE TABLE IF NOT EXISTS session (hash TEXT PRIMARY KEY, email TEXT, expires INTEGER);
      CREATE INDEX IF NOT EXISTS session_email ON session(email);
      CREATE INDEX IF NOT EXISTS session_expires ON session(expires);
      CREATE TABLE IF NOT EXISTS auth_limit (key TEXT PRIMARY KEY, expires INTEGER, count INTEGER);
      CREATE INDEX IF NOT EXISTS auth_limit_expires ON auth_limit(expires);
      CREATE TABLE IF NOT EXISTS legacy_import (email TEXT PRIMARY KEY, fingerprint TEXT NOT NULL);
    `);
  }

  row(query, ...args) { return this.sql.exec(query, ...args).toArray()[0]; }

  adminAccounts(cursor) {
    const records = this.sql.exec(`SELECT email, created, data FROM account
      WHERE email > ? AND password IS NOT NULL AND deleting = 0 ORDER BY email LIMIT 21`, cursor).toArray();
    const accounts = records.slice(0, 20).map(({email, created, data}) => ({
      email, created, countries: Object.keys(JSON.parse(data || '{}').countries || {}).filter(countryValid),
    }));
    return {accounts, cursor: records.length > 20 ? accounts.at(-1).email : null};
  }

  importVerifiedLegacyAccount(email, record, fingerprint = null) {
    const {created, data} = legacyProfile(record, email);
    // The operator must verify both historical account and mailbox ownership
    // before importing. No legacy password or session is copied.
    return this.storage.transactionSync(() => {
      if (fingerprint && this.row('SELECT 1 FROM legacy_import WHERE email = ? AND fingerprint = ?', email, fingerprint)) {
        return Boolean(this.row('SELECT 1 FROM account WHERE email = ? AND created = ? AND deleting = 0', email, created));
      }
      // Also reject a signup already in progress, not just an active account.
      if (this.row('SELECT 1 FROM signup WHERE email = ? AND expires > ?', email, this.now())) return false;
      const inserted = this.row(`INSERT INTO account (email, password, salt, created, data)
        VALUES (?, ?, ?, ?, ?) ON CONFLICT(email) DO NOTHING RETURNING created`,
        email, null, null, created, data);
      if (inserted && fingerprint) this.sql.exec('INSERT INTO legacy_import VALUES (?, ?)', email, fingerprint);
      return Boolean(inserted);
    });
  }

  limit(key, now, max, window) {
    return this.row(`INSERT INTO auth_limit VALUES (?, ?, 1) ON CONFLICT(key) DO UPDATE SET
      expires = CASE WHEN expires <= ? THEN excluded.expires ELSE expires END,
      count = CASE WHEN expires <= ? THEN 1 ELSE count + 1 END
      WHERE expires <= ? OR count < ? RETURNING count`, key, now + window, now, now, now, max);
  }

  cleanup(now) {
    for (const table of ['session', 'signup', 'account_link', 'auth_limit']) {
      this.sql.exec('DELETE FROM ' + table + ' WHERE rowid IN (SELECT rowid FROM ' + table + ' WHERE expires <= ? LIMIT 32)', now);
    }
  }

  async fetch(request) {
    if (request.method !== 'POST') return json({error: 'method_not_allowed'}, 405);
    const path = new URL(request.url).pathname;
    const data = await request.json().catch(() => null);
    if (!data || Array.isArray(data) || typeof data !== 'object') return json({error: 'invalid_request'}, 400);
    const now = this.now();
    if (path === '/reset' || path === '/confirm-delete') {
      if (typeof data.ip !== 'string' || !data.ip || data.ip.length > 80) return json({error: 'invalid_request'}, 400);
      if (!this.limit(path + ':' + await digest(data.ip), now, 20, 15 * minute)) return json({error: 'rate_limited'}, 429);
      return this.confirmLink(path === '/reset' ? 'reset' : 'delete', data, now);
    }
    const email = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
    if (['/register', '/verify', '/login', '/recover'].includes(path)) {
      if (email.length > 254 || !emailPattern.test(email) || typeof data.ip !== 'string' || data.ip.length > 80 || !data.ip) {
        return json({error: 'invalid_request'}, 400);
      }
      const [ipKey, emailKey] = await Promise.all([digest(data.ip), digest(email)]);
      const allowed = this.storage.transactionSync(() => {
        const ipLimit = path === '/register' ? 6 : 30;
        const ip = this.limit(path + ':network:' + ipKey, now, ipLimit, 60 * minute);
        if (!ip) return false;
        if (ip.count === 1) this.cleanup(now);
        const address = this.limit(path + ':address:' + emailKey, now, path === '/register' ? 3 : 10, 15 * minute);
        return Boolean(address);
      });
      if (!allowed) return json({error: 'rate_limited'}, 429);
    }
    if (path === '/register') return this.register(email, data, now);
    if (path === '/verify') return this.verify(email, data, now);
    if (path === '/login') return this.login(email, data.password, now, data.country);
    if (path === '/recover') {
      const account = this.row('SELECT email, created FROM account WHERE email = ? AND deleting = 0', email);
      if (account && !await this.isErased?.(email, account.created)) await this.sendLink('reset', email, now);
      return json({accepted: true}, 202);
    }
    if (path === '/user') return json(this.row('SELECT email, created AS cree FROM account WHERE email = ? AND deleting = 0', email) || null);

    if (typeof data.token !== 'string' || !/^[a-f0-9]{64}$/.test(data.token)) return json({error: 'authentication_required'}, 401);
    const hash = await digest(data.token);
    const currentSession = () => this.row(`SELECT a.* FROM account a JOIN session s ON s.email = a.email
      WHERE s.hash = ? AND s.expires > ?`, hash, this.now());
    let account = currentSession();
    if (!account || account.deleting || await this.isErased?.(account.email, account.created)) return json({error: 'authentication_required'}, 401);
    const current = currentSession();
    if (!current || current.deleting || current.created !== account.created) return json({error: 'authentication_required'}, 401);
    account = current;
    switch (path) {
      case '/identity': return json({email: account.email, created: account.created});
      case '/account': {
        const profile = JSON.parse(account.data);
        return json({ok: true, email: account.email, data: countryProfile(profile, data.country),
          ...(countryValid(data.country) && {historicalPending: !!historicalPending(profile), countryNeedsDecision:countryNeedsDecision(profile,data.country)})});
      }
      case '/save':
        if (!validData(data.data)) return json({error: 'invalid_data'}, 400);
        if (this.scopedProfiles || data.country !== undefined) {
          if (!countryValid(data.country)) return json({error: 'invalid_data'}, 400);
          const currentProfile=JSON.parse(account.data);
          const vehicleEdit = data.data.prefs?.vehicleEdit;
          const pending = countryNeedsDecision(currentProfile,data.country);
          if(pending&&!vehicleEdit)return json({error:'historical_profile_pending'},409);
          const profile = mergeCountryProfile(currentProfile, data.country, pending ? {prefs:{vehicleEdit}} : data.data);
          if (pending) profile.countries = currentProfile.countries;
          const saved = JSON.stringify(profile);
          if (saved.length > 64000) return json({error: 'invalid_data'}, 400);
          this.sql.exec('UPDATE account SET data = ? WHERE email = ? AND deleting = 0', saved, account.email);
          if (vehicleEdit) return json({ok:true,vehicles:profile.vehiclePool.vehicles,vehicleDefault:profile.vehiclePool.vehicleDefault});
        } else {
          this.sql.exec('UPDATE account SET data = ? WHERE email = ? AND deleting = 0', JSON.stringify(data.data), account.email);
        }
        return json({ok: true});
      case '/adopt-profile': {
        const profile=JSON.parse(account.data);
        const adopted = data.mode==='fresh' ? initializeBlankCountry(profile,data.country) : adoptHistoricalProfile(profile, data.country);
        if (!adopted) return json({error: 'historical_profile_unavailable'}, 409);
        this.sql.exec('UPDATE account SET data = ? WHERE email = ? AND deleting = 0', JSON.stringify(adopted), account.email);
        return json({ok: true, data: countryProfile(adopted, data.country), historicalPending:!!historicalPending(adopted), countryNeedsDecision:false});
      }
      case '/logout':
        this.sql.exec('DELETE FROM session WHERE hash = ?', hash);
        return json({ok: true});
      case '/logout-all':
        this.sql.exec('DELETE FROM session WHERE email = ?', account.email);
        return json({ok: true});
      case '/delete': return this.requestDeletion(account, data.password, now);
      default: return json({error: 'not_found'}, 404);
    }
  }

  async register(email, data, now) {
    if (!this.deliver) return json({error: 'verification_unavailable'}, 503);
    const code = random(24);
    const codeHash = await digest(code);
    if (this.row('SELECT 1 FROM account WHERE email = ?', email)) return json({verificationRequired: true}, 202);
    const existing = this.row('SELECT expires FROM signup WHERE email = ?', email);
    if (existing?.expires > now) return json({verificationRequired: true}, 202);
    this.sql.exec('INSERT OR REPLACE INTO signup VALUES (?, ?, ?, 0)', email, codeHash, now + 15 * minute);
    try { await this.deliver(email, code, 'verify'); }
    catch {
      this.sql.exec('DELETE FROM signup WHERE email = ? AND code = ?', email, codeHash);
      return json({error: 'verification_unavailable'}, 503);
    }
    return json({verificationRequired: true}, 202);
  }

  async sendLink(kind, email, now) {
    if (!this.deliver) return false;
    const code = random(24);
    const hash = await digest(code);
    const inserted = this.row(`INSERT INTO account_link VALUES (?, ?, ?, ?)
      ON CONFLICT(kind, email) DO UPDATE SET hash = excluded.hash, expires = excluded.expires
      WHERE account_link.expires <= ? RETURNING hash`, kind, email, hash, now + 15 * minute, now);
    if (!inserted) return true;
    try { await this.deliver(email, code, kind); }
    catch {
      this.sql.exec('DELETE FROM account_link WHERE hash = ?', hash);
      return false;
    }
    return true;
  }

  async receipt(email, kind) {
    try { await this.notify?.(email, kind); }
    catch { /* The operation committed already, even when the receipt fails. */ }
  }

  async verify(email, {code, password, data, country}, now) {
    if (typeof code !== 'string' || !/^[a-f0-9]{48}$/.test(code) || !validPassword(password) || !validData(data)) {
      return json({error: 'verification_invalid'}, 400);
    }
    const hash = await digest(code);
    const salt = random(16);
    const storedPassword = await passwordHash(password, salt);
    const verified = this.storage.transactionSync(() => {
      const pending = this.row('SELECT * FROM signup WHERE email = ? AND expires > ? AND tries < 5', email, now);
      if (!pending) return false;
      if (!equal(hash, pending.code)) {
        this.sql.exec('UPDATE signup SET tries = tries + 1 WHERE email = ?', email);
        return false;
      }
      if (this.scopedProfiles && !countryValid(country)) return false;
      const profile = countryValid(country) ? mergeCountryProfile({}, country, data) : data;
      const inserted = this.row('INSERT OR IGNORE INTO account (email, password, salt, created, data) VALUES (?, ?, ?, ?, ?) RETURNING email',
        email, storedPassword, salt, now, JSON.stringify(profile));
      this.sql.exec('DELETE FROM signup WHERE email = ?', email);
      return Boolean(inserted);
    });
    if (!verified) return json({error: 'verification_invalid'}, 400);
    await this.receipt(email, 'verified');
    return json({verified: true});
  }

  async login(email, password, now, country) {
    if (!validPassword(password)) {
      return json({error: 'invalid_credentials'}, 401);
    }
    const account = this.row('SELECT * FROM account WHERE email = ? AND deleting = 0', email);
    const candidate = await passwordHash(password, account?.salt ?? '00000000000000000000000000000000');
    if (!equal(candidate, account?.password ?? '0'.repeat(64)) || !account?.password || await this.isErased?.(email, account.created)) {
      return json({error: 'invalid_credentials'}, 401);
    }
    const token = random(32);
    const hash = await digest(token);
    const issued = this.storage.transactionSync(() => {
      if (!this.row('SELECT 1 FROM account WHERE email = ? AND created = ? AND password = ? AND deleting = 0',
        email, account.created, account.password)) return false;
      this.sql.exec('DELETE FROM session WHERE email = ? AND expires <= ?', email, now);
      this.sql.exec(`DELETE FROM session WHERE hash IN
        (SELECT hash FROM session WHERE email = ? ORDER BY expires DESC, rowid DESC LIMIT -1 OFFSET 4)`, email);
      this.sql.exec('INSERT INTO session VALUES (?, ?, ?)', hash, email, now + 14 * day);
      return true;
    });
    const profile = issued ? JSON.parse(account.data) : null;
    return issued ? json({ok: true, token, data: countryProfile(profile, country),
      ...(countryValid(country) && {historicalPending: !!historicalPending(profile),countryNeedsDecision:countryNeedsDecision(profile,country)})}) : json({error: 'invalid_credentials'}, 401);
  }

  async requestDeletion(account, password, now) {
    if (!this.erase) return json({error: 'erasure_unavailable'}, 503);
    if (!this.limit('delete:' + await digest(account.email), now, 6, 15 * minute)) {
      return json({error: 'rate_limited'}, 429);
    }
    if (!validPassword(password) || !account.password || !equal(await passwordHash(password, account.salt), account.password)) {
      return json({error: 'invalid_credentials'}, 401);
    }
    if (!this.row('SELECT 1 FROM account WHERE email = ? AND password = ? AND deleting = 0', account.email, account.password)) {
      return json({error: 'invalid_credentials'}, 401);
    }
    return await this.sendLink('delete', account.email, now) ? json({accepted: true}, 202)
      : json({error: 'verification_unavailable'}, 503);
  }

  async confirmLink(kind, {code, password}, now) {
    if (typeof code !== 'string' || !/^[a-f0-9]{48}$/.test(code) || (kind === 'reset' && !validPassword(password))) {
      return json({error: 'link_invalid'}, 400);
    }
    const hash = await digest(code);
    const find = () => this.row(`SELECT a.email, a.created FROM account_link l JOIN account a ON a.email = l.email
      WHERE l.kind = ? AND l.hash = ? AND l.expires > ? AND a.deleting = 0`, kind, hash, this.now());
    const before = find();
    if (!before || await this.isErased?.(before.email, before.created)) return json({error: 'link_invalid'}, 400);
    const salt = kind === 'reset' ? random(16) : null;
    const updated = salt ? await passwordHash(password, salt) : null;
    const account = this.storage.transactionSync(() => {
      const current = find();
      if (!current) return null;
      this.sql.exec('DELETE FROM account_link WHERE hash = ?', hash);
      if (kind === 'reset') {
        this.sql.exec('UPDATE account SET password = ?, salt = ? WHERE email = ?', updated, salt, current.email);
        if (!this.row('SELECT 1 FROM account WHERE email = ? AND password = ? AND salt = ?',
          current.email, updated, salt)) throw new Error('Password update failed');
        this.sql.exec('DELETE FROM session WHERE email = ?', current.email);
        this.sql.exec('DELETE FROM account_link WHERE email = ?', current.email);
      } else {
        this.sql.exec('UPDATE account SET deleting = 1 WHERE email = ?', current.email);
      }
      return current;
    });
    if (!account) return json({error: 'link_invalid'}, 400);
    if (kind === 'delete') return this.deleteAccount(account);
    await this.receipt(account.email, 'reset-done');
    return json({reset: true, email: account.email});
  }

  async deleteAccount(account) {
    try { await this.erase(account.email, account.created); }
    catch (error) {
      // A failed multi-store erasure can already have removed some data. Never
      // reopen that account automatically; a trusted retry completes the purge.
      if (error.status === 409) this.sql.exec('UPDATE account SET deleting = 0 WHERE email = ? AND created = ?', account.email, account.created);
      const code = error.code === 'stripe_checkout_open' ? 'checkout_open' :
        error.code === 'billing_in_progress' ? 'billing_in_progress' : 'subscription_open';
      return json({error: error.status === 409 ? code : 'erasure_pending'}, error.status === 409 ? 409 : 503);
    }
    this.storage.transactionSync(() => {
      const current = this.row('SELECT 1 FROM account WHERE email = ? AND created = ?', account.email, account.created);
      if (!current) return;
      this.sql.exec('DELETE FROM signup WHERE email = ?', account.email);
      this.sql.exec('DELETE FROM account_link WHERE email = ?', account.email);
      this.sql.exec('DELETE FROM session WHERE email = ?', account.email);
      this.sql.exec('DELETE FROM legacy_import WHERE email = ?', account.email);
      this.sql.exec('DELETE FROM account WHERE email = ?', account.email);
    });
    await this.receipt(account.email, 'deleted');
    return json({deleted: true, email: account.email});
  }

  async resumeDeletion(email, created) {
    const account = this.row('SELECT email, created FROM account WHERE email = ? AND created = ? AND deleting = 1', email, created);
    if (!account) return json({error: 'not_found'}, 404);
    return this.deleteAccount(account);
  }
}
