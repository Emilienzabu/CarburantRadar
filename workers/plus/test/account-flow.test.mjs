import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {Accounts} from '../src/accounts.mjs';
import {accountGateway} from '../src/account-gateway.mjs';
import {allowedTestRecipient} from '../src/brevo.mjs';
import {readFile} from 'node:fs/promises';

test('activation, deux réinitialisations et connexion via les routes publiques pour les deux boîtes', async () => {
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
  const mail = new Map();
  const diagnostics = [];
  const settings = {deliver: async (email, code, kind) => mail.set(email + ':' + kind, code),
    diagnostic: (_email, operation, outcome) => diagnostics.push([operation, outcome])};
  let accounts = new Accounts(storage, settings);
  const {vars} = JSON.parse(await readFile(new URL('../wrangler.preprod.jsonc', import.meta.url), 'utf8'));
  const env = {SECURE_ACCOUNTS: {getByName(name) {
    assert.equal(name, 'accounts');
    return {fetch: (url, init) => accounts.fetch(new Request(url, init))};
  }}};
  const call = (path, data, token) => accountGateway(new Request('https://preview.example.test' + path, {
    method: 'POST', headers: {'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.8',
      ...(token && {Authorization: 'Bearer ' + token})}, body: JSON.stringify(data),
  }), env);
  for (const email of ['contact@carburantradar.fr', 'carburantradar@gmail.com']) {
    assert.equal(allowedTestRecipient(vars, email), true);
    const alias = ' ' + email.toUpperCase() + ' ';
    const initial = 'fixture-initial-É9!';
    assert.equal((await call('/register', {email: alias})).status, 202);
    assert.equal((await call('/verify-email', {email: alias, code: mail.get(email + ':verify'), password: initial, data: {}})).status, 200);
    const creation = db.prepare('SELECT created FROM account WHERE email = ?').get(email).created;
    let old = initial;
    for (const password of ['fixture-reset-one-É9!', 'fixture-reset-two-É9!']) {
      assert.equal((await call('/account/recover', {email: alias})).status, 202);
      const reset = await call('/account/reset', {code: mail.get(email + ':reset'), password});
      assert.equal(reset.status, 200);
      assert.equal((await reset.json()).email, email);
      accounts = new Accounts(storage, settings);
      assert.equal((await call('/login', {email, password: old})).status, 401);
      const connected = await call('/login', {email: alias, password});
      assert.equal(connected.status, 200);
      assert.match((await connected.json()).token, /^[a-f0-9]{64}$/);
      assert.equal(db.prepare('SELECT created FROM account WHERE email = ?').get(email).created, creation);
      old = password;
    }
  }
  assert.equal(diagnostics.filter(entry => entry.join(':') === 'reset:password_persisted').length, 4);
  assert.equal(diagnostics.filter(entry => entry.join(':') === 'login:session_issued').length, 4);
  assert.equal(diagnostics.filter(entry => entry.join(':') === 'login:password_mismatch').length, 4);
  db.close();
});
