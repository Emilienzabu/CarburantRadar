import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {Accounts} from '../src/accounts.mjs';
import {accountGateway} from '../src/account-gateway.mjs';
import {accountIdentity} from '../src/proxy.mjs';

test('la boîte doit être vérifiée avant la création du compte et les sessions sont isolées', async () => {
  const db = new DatabaseSync(':memory:');
  const storage = {
    sql: {exec(query, ...args) {
      if (query.startsWith('\n')) return db.exec(query);
      const statement = db.prepare(query);
      if (statement.columns().length) return {toArray: () => statement.all(...args)};
      return statement.run(...args);
    }},
    transactionSync(callback) {
      db.exec('BEGIN');
      try { const result = callback(); db.exec('COMMIT'); return result; }
      catch (error) { db.exec('ROLLBACK'); throw error; }
    },
  };
  let now = Date.parse('2026-11-29T12:00:00Z');
  const sent = new Map();
  const erased = [];
  let subscriptionOpen = true;
  const settings = {
    now: () => now, deliver: async (email, code) => { sent.set(email, code); },
    erase: async (email, created) => {
      if (subscriptionOpen) throw Object.assign(new Error('Subscription open'), {status: 409});
      erased.push({email, created});
    },
    notify: async () => {},
  };
  let accounts = new Accounts(storage, settings);
  const call = (path, data) => accounts.fetch(new Request('https://accounts.internal' + path, {
    method: 'POST', body: JSON.stringify({ip: '198.51.100.1', ...data}),
  }));
  const password = 'test-password-only';
  const [a, b] = ['a@example.invalid', 'b@example.invalid'];
  for (const email of [a, b]) {
    assert.equal((await call('/register', {email})).status, 202);
    assert.equal((await call('/login', {email, password})).status, 401);
    const verify = {email, password, code: sent.get(email), data: {marker: email}};
    const pair = await Promise.all([call('/verify', verify), call('/verify', verify)]);
    assert.deepEqual(pair.map(res => res.status).sort(), [200, 400]);
  }
  const login = async email => (await (await call('/login', {email, password})).json()).token;
  const first = await login(a);
  const second = await login(a);
  const other = await login(b);
  assert.ok(first && second && other);
  assert.equal(db.prepare('SELECT 1 FROM session WHERE hash = ?').get(first), undefined);
  const saved = await call('/save', {token: first, email: b, data: {marker: 'updated'}});
  assert.equal(saved.status, 200);
  assert.deepEqual((await (await call('/account', {token: other})).json()).data, {marker: b});
  assert.equal((await call('/logout-all', {token: second})).status, 200);
  assert.equal((await call('/identity', {token: first})).status, 401);
  assert.equal((await call('/identity', {token: other})).status, 200);
  const last = await login(a);
  assert.equal((await call('/recover', {email: a})).status, 202);
  const reset = {code: sent.get(a), password: 'new-test-password'};
  assert.deepEqual((await Promise.all([call('/reset', reset), call('/reset', reset)])).map(r => r.status).sort(), [200, 400]);
  assert.equal((await call('/identity', {token: last})).status, 401);
  assert.equal((await call('/login', {email: a, password})).status, 401);
  const changed = (await (await call('/login', {email: a, password: reset.password})).json()).token;
  assert.equal((await call('/delete', {token: changed, password: reset.password})).status, 202);
  assert.equal(erased.length, 0);
  assert.equal((await call('/confirm-delete', {code: reset.code})).status, 400);
  const refused = await call('/confirm-delete', {code: sent.get(a)});
  assert.equal(refused.status, 409);
  assert.deepEqual(await refused.json(), {error: 'subscription_open'});
  assert.equal(erased.length, 0);
  assert.equal((await call('/identity', {token: changed})).status, 200);
  subscriptionOpen = false;
  assert.equal((await call('/delete', {token: changed, password: reset.password})).status, 202);
  const deletion = {code: sent.get(a)};
  assert.deepEqual((await Promise.all([call('/confirm-delete', deletion), call('/confirm-delete', deletion)])).map(r => r.status).sort(), [200, 400]);
  assert.deepEqual(erased, [{email: a, created: now}]);
  assert.equal((await call('/identity', {token: changed})).status, 401);
  assert.equal((await call('/identity', {token: other})).status, 200);
  for (const table of ['account', 'session', 'signup', 'account_link']) {
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM ' + table + ' WHERE email = ?').get(a).count, 0);
  }
  now += 14 * 86400000;
  assert.equal((await call('/identity', {token: other})).status, 401);
  for (let index = 0; index < 6; index++) {
    assert.equal((await call('/register', {email: index + '@example.invalid'})).status, 202);
  }
  accounts = new Accounts(storage, settings);
  assert.equal((await call('/register', {email: 'limited@example.invalid'})).status, 429);
  const legacy = 'legacy@example.invalid';
  const profile = {email: legacy, cree: now - 86400000, donnees: {favs: {example: true}}};
  assert.throws(() => accounts.importVerifiedLegacyAccount(legacy, {...profile, email: b}));
  assert.equal(accounts.importVerifiedLegacyAccount(legacy, profile), true);
  assert.equal(accounts.importVerifiedLegacyAccount(legacy, {...profile, cree: now}), false);
  assert.equal((await call('/login', {email: legacy, password})).status, 401);
  assert.equal((await call('/recover', {email: legacy})).status, 202);
  assert.equal((await call('/reset', {code: sent.get(legacy), password})).status, 200);
  const migrated = await login(legacy);
  const identity = await (await call('/identity', {token: migrated})).json();
  assert.deepEqual(identity, {email: legacy, created: profile.cree});
  assert.equal(await accountIdentity(legacy, identity.created), await accountIdentity(legacy, profile.cree));
  assert.deepEqual((await (await call('/account', {token: migrated})).json()).data, profile.donnees);
});

test('la passerelle refuse les origines étrangères et les formulaires sans JSON', async () => {
  const rejected = await accountGateway(new Request('https://proxy.example.test/register', {
    method: 'POST', headers: {Origin: 'https://other.example.test'},
  }), {});
  assert.equal(rejected.status, 403);
  assert.equal(rejected.headers.get('Access-Control-Allow-Origin'), null);
  const form = await accountGateway(new Request('https://proxy.example.test/login', {
    method: 'POST', headers: {'Content-Type': 'application/x-www-form-urlencoded'},
  }), {});
  assert.equal(form.status, 415);
  const preflight = await accountGateway(new Request('https://proxy.example.test/account', {
    method: 'OPTIONS', headers: {Origin: 'https://carburantradar.fr'},
  }), {});
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), 'https://carburantradar.fr');
});
