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
  constructor(storage, {deliver, erase, now = Date.now}) {
    this.storage = storage;
    this.deliver = deliver;
    this.erase = erase;
    this.now = now;
    this.sql = storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS account (email TEXT PRIMARY KEY, password TEXT, salt TEXT, created INTEGER,
        data TEXT, deleting INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS signup (email TEXT PRIMARY KEY, code TEXT, expires INTEGER, tries INTEGER);
      CREATE INDEX IF NOT EXISTS signup_expires ON signup(expires);
      CREATE TABLE IF NOT EXISTS session (hash TEXT PRIMARY KEY, email TEXT, expires INTEGER);
      CREATE INDEX IF NOT EXISTS session_email ON session(email);
      CREATE INDEX IF NOT EXISTS session_expires ON session(expires);
      CREATE TABLE IF NOT EXISTS auth_limit (key TEXT PRIMARY KEY, expires INTEGER, count INTEGER);
      CREATE INDEX IF NOT EXISTS auth_limit_expires ON auth_limit(expires);
    `);
  }

  row(query, ...args) { return this.sql.exec(query, ...args).toArray()[0]; }

  limit(key, now, max, window) {
    return this.row(`INSERT INTO auth_limit VALUES (?, ?, 1) ON CONFLICT(key) DO UPDATE SET
      expires = CASE WHEN expires <= ? THEN excluded.expires ELSE expires END,
      count = CASE WHEN expires <= ? THEN 1 ELSE count + 1 END
      WHERE expires <= ? OR count < ? RETURNING count`, key, now + window, now, now, now, max);
  }

  cleanup(now) {
    for (const table of ['session', 'signup', 'auth_limit']) {
      this.sql.exec('DELETE FROM ' + table + ' WHERE rowid IN (SELECT rowid FROM ' + table + ' WHERE expires <= ? LIMIT 32)', now);
    }
  }

  async fetch(request) {
    if (request.method !== 'POST') return json({error: 'method_not_allowed'}, 405);
    const path = new URL(request.url).pathname;
    const data = await request.json().catch(() => null);
    if (!data || Array.isArray(data) || typeof data !== 'object') return json({error: 'invalid_request'}, 400);
    const now = this.now();
    const email = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
    if (['/register', '/verify', '/login'].includes(path)) {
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
    if (path === '/login') return this.login(email, data.password, now);

    if (typeof data.token !== 'string' || !/^[a-f0-9]{64}$/.test(data.token)) return json({error: 'authentication_required'}, 401);
    const hash = await digest(data.token);
    const account = this.row(`SELECT a.* FROM account a JOIN session s ON s.email = a.email
      WHERE s.hash = ? AND s.expires > ?`, hash, now);
    if (!account || (account.deleting && path !== '/delete')) return json({error: 'authentication_required'}, 401);
    switch (path) {
      case '/identity': return json({email: account.email, created: account.created});
      case '/account': return json({ok: true, email: account.email, data: JSON.parse(account.data)});
      case '/save':
        if (!validData(data.data)) return json({error: 'invalid_data'}, 400);
        this.sql.exec('UPDATE account SET data = ? WHERE email = ? AND deleting = 0', JSON.stringify(data.data), account.email);
        return json({ok: true});
      case '/logout':
        this.sql.exec('DELETE FROM session WHERE hash = ?', hash);
        return json({ok: true});
      case '/logout-all':
        this.sql.exec('DELETE FROM session WHERE email = ?', account.email);
        return json({ok: true});
      case '/delete': return this.deleteAccount(account, data.password);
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
    try { await this.deliver(email, code); }
    catch {
      this.sql.exec('DELETE FROM signup WHERE email = ? AND code = ?', email, codeHash);
      return json({error: 'verification_unavailable'}, 503);
    }
    return json({verificationRequired: true}, 202);
  }

  async verify(email, {code, password, data}, now) {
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
      this.sql.exec('INSERT OR IGNORE INTO account (email, password, salt, created, data) VALUES (?, ?, ?, ?, ?)',
        email, storedPassword, salt, now, JSON.stringify(data));
      this.sql.exec('DELETE FROM signup WHERE email = ?', email);
      return true;
    });
    return verified ? json({verified: true}) : json({error: 'verification_invalid'}, 400);
  }

  async login(email, password, now) {
    if (!validPassword(password)) return json({error: 'invalid_credentials'}, 401);
    const account = this.row('SELECT * FROM account WHERE email = ? AND deleting = 0', email);
    const candidate = await passwordHash(password, account?.salt ?? '00000000000000000000000000000000');
    if (!equal(candidate, account?.password ?? '0'.repeat(64)) || !account) return json({error: 'invalid_credentials'}, 401);
    const token = random(32);
    const hash = await digest(token);
    const issued = this.storage.transactionSync(() => {
      if (!this.row('SELECT 1 FROM account WHERE email = ? AND created = ? AND deleting = 0', email, account.created)) return false;
      this.sql.exec('DELETE FROM session WHERE email = ? AND expires <= ?', email, now);
      this.sql.exec(`DELETE FROM session WHERE hash IN
        (SELECT hash FROM session WHERE email = ? ORDER BY expires DESC, rowid DESC LIMIT -1 OFFSET 4)`, email);
      this.sql.exec('INSERT INTO session VALUES (?, ?, ?)', hash, email, now + 14 * day);
      return true;
    });
    return issued ? json({ok: true, token, data: JSON.parse(account.data)}) : json({error: 'invalid_credentials'}, 401);
  }

  async deleteAccount(account, password) {
    if (!this.erase) return json({error: 'erasure_unavailable'}, 503);
    if (!this.limit('delete:' + await digest(account.email), this.now(), 6, 15 * minute)) {
      return json({error: 'rate_limited'}, 429);
    }
    if (!validPassword(password) || !equal(await passwordHash(password, account.salt), account.password)) {
      return json({error: 'invalid_credentials'}, 401);
    }
    this.sql.exec('UPDATE account SET deleting = 1 WHERE email = ? AND created = ?', account.email, account.created);
    try { await this.erase(account.email, account.created); }
    catch (error) {
      if (error.status === 409 && !account.deleting) {
        this.sql.exec('UPDATE account SET deleting = 0 WHERE email = ? AND created = ?', account.email, account.created);
      }
      return json({error: error.status === 409 ? 'subscription_open' : 'erasure_pending'}, error.status === 409 ? 409 : 503);
    }
    this.storage.transactionSync(() => {
      const current = this.row('SELECT 1 FROM account WHERE email = ? AND created = ?', account.email, account.created);
      if (!current) return;
      this.sql.exec('DELETE FROM signup WHERE email = ?', account.email);
      this.sql.exec('DELETE FROM session WHERE email = ?', account.email);
      this.sql.exec('DELETE FROM account WHERE email = ?', account.email);
    });
    return json({deleted: true});
  }
}
