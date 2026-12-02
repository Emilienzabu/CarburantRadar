import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {Accounts} from '../src/accounts.mjs';
import {LegacyRegistry, legacyFingerprint} from '../src/legacy-registry.mjs';
import {migrationProxyFetch} from '../src/migration-proxy.mjs';
import {PlusLedger} from '../src/ledger.mjs';
import {handleRequest} from '../src/http.mjs';
import {accountIdentity} from '../src/proxy.mjs';
import {sealKvBackup, restoreKvBackup} from '../src/kv-backup.mjs';

const fixtureOrigin = 'https://rehearsal.example.invalid';
const accountA = 'keep@example.invalid', accountB = 'erase@example.invalid', ambiguous = 'unknown@example.invalid';
const password = 'new-fixture-password';
const created = Date.now() - 30 * 86400000;
const reviewed = {method: 'independent_review', evidence: crypto.randomUUID()};
const verifiedDevice = {method: 'verified_device_review', evidence: crypto.randomUUID()};
const adminSecret = 'a'.repeat(48);
const oldSession = 'session:' + 'a'.repeat(43);
const oldPush = 'sub_123_a', otherPush = 'sub_124_b', unknownPush = 'sub_125_c';

function sqlite() {
  const db = new DatabaseSync(':memory:');
  const sql = {exec(query, ...args) {
    if (query.startsWith('\n')) return db.exec(query);
    const statement = db.prepare(query);
    return statement.columns().length ? {toArray: () => statement.all(...args)} : statement.run(...args);
  }};
  return {db, sql, transactionSync(fn) {
    db.exec('BEGIN'); try { const value = fn(); db.exec('COMMIT'); return value; }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  }};
}
function d1(db) {
  return {prepare(query) {
    const stmt = db.prepare(query);
    const wrap = args => {
      const binding = Object.fromEntries(args.map((value, index) => [String(index + 1), value]));
      return {run: async () => stmt.run(binding), all: async () => ({results: stmt.all(binding)}),
        first: async () => stmt.get(binding)};
    };
    return {...wrap([]), bind: (...args) => wrap(args)};
  }};
}
function kv(entries = [], failAt = Infinity) {
  const data = new Map(entries.map(([key, value]) => [key, {value}]));
  let writes = 0, failDelete;
  const namespace = {
    data, async get(key) { return data.get(key)?.value ?? null; },
    async list({prefix = '', limit = 1000, cursor} = {}) {
      const keys = [...data.keys()].sort().filter(key => key.startsWith(prefix) && (!cursor || key > cursor));
      const page = keys.slice(0, limit);
      return {keys: page.map(name => ({name, expiration: data.get(name).expiration})), list_complete: keys.length <= limit,
        ...(keys.length > limit && {cursor: page.at(-1)})};
    },
    async put(key, value, options) {
      if (++writes === failAt) throw new Error('simulated write failure');
      data.set(key, {value: typeof value === 'string' ? value : new TextDecoder().decode(value), ...options});
    },
    async getWithMetadata(key) {
      const entry = data.get(key);
      return {value: entry ? new TextEncoder().encode(entry.value).buffer : null, metadata: entry?.metadata};
    },
    async delete(key) {
      if (failDelete === key) { failDelete = null; throw new Error('simulated deletion failure'); }
      data.delete(key);
    },
    failNextDelete(key) { failDelete = key; },
  };
  return namespace;
}
const profile = {favs: {'42': true}, names: {'42': 'Station préférée'}, reps: [{lat: 48.8, lon: 2.3}],
  prefs: {fuel: 'E10', radius: 5}, vehicles: [{name: 'Test', carburant: 'E10'}], extra: {theme: 'dark'}};
const oldRecord = email => JSON.stringify({email, cree: created, donnees: profile, hash: 'legacy-password-hash', sel: 'legacy-salt'});
const push = JSON.stringify({sub: {endpoint: 'https://fcm.googleapis.com/fcm/send/fixture', keys: {p256dh: 'a'.repeat(87), auth: 'b'.repeat(22)}},
  lat: 48.8, lon: 2.35, carburant: 'E10', rayon: 5, seuil: 3});

function harness() {
  const legacyUsers = kv([[one(accountA), oldRecord(accountA)], [one(accountB), oldRecord(accountB)],
    [one(ambiguous), oldRecord(ambiguous)], [oldSession, accountB],
    ...Array.from({length: 12}, (_, i) => ['session:' + String(i).padStart(43, '0'), accountB])]);
  const legacySubs = kv([[oldPush, push], [otherPush, push], [unknownPush, push]]);
  const stats = sqlite(); stats.db.exec('CREATE TABLE usage_days(uid TEXT, jour TEXT, pays TEXT, email TEXT, ville TEXT, PRIMARY KEY(uid, jour)); CREATE INDEX idx_usage_days_jour ON usage_days(jour)');
  stats.db.prepare('INSERT INTO usage_days VALUES (?, ?, ?, ?, ?)').run('historical-a', '2026-11-01', 'france', accountA, 'private');
  stats.db.prepare('INSERT INTO usage_days VALUES (?, ?, ?, ?, ?)').run('historical-b', '2026-11-01', 'france', accountB, 'private');
  const storage = sqlite(), controlStorage = sqlite(), creditStorage = sqlite();
  const ledger = new PlusLedger(creditStorage.sql, creditStorage.transactionSync);
  let registry = new LegacyRegistry(controlStorage, {users: legacyUsers, subscriptions: legacySubs, stats: d1(stats.db), secret: 'c'.repeat(64)});
  const mails = new Map();
  const settings = {deliver: async (email, code, kind) => mails.set(email + ':' + kind, code),
    isErased: async (email, date) => registry.hasAccountIdentity(await accountIdentity(email, date)),
    erase: async (email, date) => {
      ledger.erase(await accountIdentity(email, date));
      if (!await registry.eraseStep(email, date)) throw new Error('requires resume');
    }};
  const accounts = new Accounts(storage, settings);
  const binding = get => ({getByName: get});
  const italy = sqlite();
  italy.db.exec('CREATE TABLE stations_it (id TEXT,gestore TEXT,bandiera TEXT,adresse TEXT,ville TEXT,provincia TEXT,lat REAL,lon REAL,benzina_prix REAL,gasolio_prix REAL,gpl_prix REAL,metano_prix REAL,maj INTEGER);');
  italy.db.prepare('INSERT INTO stations_it VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run('it-fixture', 'gestore', 'brand', 'address', 'Roma', 'RM', 41.9, 12.5, 1.7, 1.6, .7, null, created);
  const env = {
    PROXY_ALLOWED_ORIGIN: fixtureOrigin, LEGACY_USERS: legacyUsers, LEGACY_SUBS: legacySubs,
    DB_STATS: d1(stats.db), DB_ITALIE: d1(italy.db), ADMIN_SECRET: adminSecret,
    SECURE_ACCOUNTS: binding(() => ({fetch: (url, options) => accounts.fetch(new Request(url, options))})),
    MIGRATION_REGISTRY: binding(() => ({
      hasAccount: email => registry.hasAccount(email), hasAccountIdentity: id => registry.hasAccountIdentity(id),
      signupAllowed: email => registry.signupAllowed(email),
      limit: (...args) => registry.limit(...args), dailyUid: (...args) => registry.dailyUid(...args),
      claim: (email, token) => registry.claim(email, token, (...args) => accounts.importVerifiedLegacyAccount(...args)),
      managePush: (...args) => registry.managePush(...args),
    })),
    PLUS: {fetch: (url, options) => handleRequest(new Request(url, options), ledger, adminSecret, Date.now())},
  };
  const context = {waitUntil(promise) { void promise; }};
  const call = (path, body, {token, origin = fixtureOrigin, admin, ip = '198.51.100.1'} = {}) =>
    migrationProxyFetch(new Request(fixtureOrigin + path, {
      method: body === undefined ? 'GET' : 'POST', headers: {Origin: origin, 'CF-Connecting-IP': ip,
        ...(body !== undefined && {'Content-Type': 'application/json'}),
        ...(token && {Authorization: 'Bearer ' + token}), ...(admin && {'X-Admin-Key': admin})},
      ...(body !== undefined && {body: JSON.stringify(body)}),
    }), env, context);
  const restartRegistry = () => { registry = new LegacyRegistry(controlStorage, {users: env.LEGACY_USERS,
    subscriptions: env.LEGACY_SUBS, stats: env.DB_STATS, secret: 'c'.repeat(64)}); return registry; };
  return {env, call, mails, ledger, accounts, storage, registry: () => registry, restartRegistry, legacyUsers, legacySubs, stats};
}
const one = email => 'user:' + email;
async function inventory(h) {
  assert.equal(await h.registry().signupAllowed('new@example.invalid'), false);
  assert.equal(await h.registry().inventoryStep(), true);
  assert.equal(await h.registry().signupAllowed('new@example.invalid'), true);
  assert.equal(await h.registry().signupAllowed(accountA), false);
}
async function activate(h, email, ip) {
  const token = await h.registry().issueClaim(email, reviewed);
  assert.equal((await h.call('/account/migration/claim', {email, claim: token}, {ip})).status, 202);
  assert.equal((await h.call('/account/migration/claim', {email, claim: token}, {ip})).status, 400);
  assert.equal((await h.call('/login', {email, password: 'legacy-password-hash'}, {ip})).status, 401);
  const code = h.mails.get(email + ':reset');
  assert.ok(code);
  assert.equal((await h.call('/account/reset', {password, code}, {ip})).status, 200);
  const login = await h.call('/login', {email, password}, {ip});
  assert.equal(login.status, 200);
  return (await login.json()).token;
}

test('bascule complète: preuve indépendante + boîte, conservation des profils et crédits, isolation et refus anciens jetons', async () => {
  const h = harness();
  await inventory(h);
  assert.equal((await h.call('/register', {email: ambiguous})).status, 202);
  assert.equal((await h.call('/account/recover', {email: ambiguous})).status, 202);
  assert.equal(h.mails.size, 0);
  assert.equal((await h.call('/account', undefined, {token: oldSession.slice(8)})).status, 401);
  await assert.rejects(h.registry().issueClaim(accountA, {method: 'email_only', evidence: crypto.randomUUID()}));
  assert.equal((await h.call('/account/migration/claim', {email: accountA, claim: 'f'.repeat(64)})).status, 400);
  const wrong = await h.registry().issueClaim(accountA, reviewed);
  assert.equal((await h.call('/account/migration/claim', {email: accountB, claim: wrong})).status, 400);
  const identityA = await accountIdentity(accountA, created);
  h.ledger.claim(identityA, Date.now(), created); // old identity already has 6 credits
  const tokenA = await activate(h, accountA, '198.51.100.2');
  const tokenB = await activate(h, accountB, '198.51.100.3');
  assert.deepEqual((await (await h.call('/account', undefined, {token: tokenA})).json()).data, profile);
  const accountRow = h.storage.db.prepare('SELECT created, password, salt FROM account WHERE email = ?').get(accountA);
  assert.equal(accountRow.created, created);
  assert.ok(accountRow.password !== 'legacy-password-hash' && accountRow.salt !== 'legacy-salt');
  const a = await h.call('/plus/status', {account: 'ignored', created: Date.now(), email: accountB}, {token: tokenA});
  assert.equal((await a.json()).credits, 6);
  assert.equal((await (await h.call('/plus/status', {}, {token: tokenB})).json()).credits, 5);
  assert.equal((await h.call('/plus/status', {}, {token: oldSession.slice(8)})).status, 401);
  assert.equal((await h.call('/plus/simulation/start', {}, {token: tokenA})).status, 404);
  assert.equal((await h.call('/plus/checkout', {}, {token: tokenA})).status, 404);
  assert.equal((await h.call('/unsubscribe', {key: oldPush})).status, 401);
  assert.equal((await h.call('/subscribe', {}, {token: tokenA})).status, 410);
  assert.equal((await h.call('/unsubscribe', {key: unknownPush}, {token: tokenA})).status, 404);
  assert.equal(await h.registry().approvePush(accountA, created, oldPush, {...verifiedDevice, fingerprint: 'a'.repeat(64)}), false);
  const proof = {...verifiedDevice, fingerprint: await legacyFingerprint(push)};
  assert.equal(await h.registry().approvePush(accountA, created, oldPush, proof), true);
  assert.equal(await h.registry().approvePush(accountB, created, oldPush, proof), false);
  const alert = await h.registry().verifiedAlert(accountA, created, oldPush);
  assert.deepEqual(alert.settings, {name: 'Alerte historique', lat: 48.8, lon: 2.35, carburant: 'E10', rayon: 5, seuil: 3});
  const migrateAlert = () => h.env.PLUS.fetch('https://plus.internal/migration/alert', {
    method: 'POST', headers: {Authorization: 'Bearer ' + adminSecret}, body: JSON.stringify(alert),
  });
  assert.equal((await h.env.PLUS.fetch('https://plus.internal/migration/alert', {method: 'POST', body: JSON.stringify(alert)})).status, 403);
  assert.equal((await migrateAlert()).status, 200);
  assert.equal((await migrateAlert()).status, 200);
  assert.equal(h.ledger.alerts(identityA, Date.now(), created, true).length, 1);
  assert.equal(h.ledger.alerts(identityA, Date.now(), created, true)[0].paused, true);
  assert.equal(h.ledger.status(identityA, Date.now(), created).credits, 6);
  assert.equal((await h.call('/plus/migration/alert', alert, {token: tokenA})).status, 404);
  assert.equal((await h.call('/update-names', {key: oldPush, names: {'42':'New name'}}, {token: tokenB})).status, 404);
  assert.equal((await h.call('/update-names', {key: oldPush, names: {'42':'New name'}}, {token: tokenA})).status, 200);
  assert.equal((await h.call('/unsubscribe', {key: oldPush}, {token: tokenB})).status, 404);
  assert.equal(await h.legacySubs.get(unknownPush), push);
  assert.equal((await h.call('/track', {uid: 'test-fixture-uid', pays: 'italie', email: accountB, ville: 'injected'})).status, 200);
  assert.equal((await h.call('/track', {uid: 'test-fixture-uid', pays: 'italie', email: accountB})).status, 200);
  const stats = h.stats.db.prepare("SELECT email,ville FROM usage_days WHERE uid NOT LIKE 'historical-%'").all();
  assert.equal(stats.length, 1);
  assert.equal(stats[0].email, null); assert.equal(stats[0].ville, null);
  assert.equal((await h.call('/admin/stats')).status, 403);
  assert.equal((await h.call('/admin/users', undefined, {admin: adminSecret})).status, 410);
  assert.equal((await h.call('/admin/day-users', undefined, {admin: adminSecret})).status, 410);
  assert.equal((await h.call('/admin/stats', undefined, {admin: adminSecret})).status, 200);
  assert.equal((await h.call('/track', {}, {origin: 'https://attacker.example.invalid'})).status, 403);
  assert.equal((await h.call('/account/migration/claim', {email: accountA, claim: 'a'.repeat(64)}, {origin: 'https://attacker.example.invalid'})).status, 403);
});

test('un enregistrement modifié, une revendication concurrente ou une collision ne remplace jamais un profil', async () => {
  const h = harness();
  await inventory(h);
  const token = await h.registry().issueClaim(accountA, reviewed);
  await h.legacyUsers.put(one(accountA), JSON.stringify({email: accountA, cree: created, donnees: {changed: true}}));
  assert.equal((await h.call('/account/migration/claim', {email: accountA, claim: token})).status, 400);
  assert.equal(h.storage.db.prepare('SELECT COUNT(*) AS n FROM account').get().n, 0);
  const approved = await h.registry().issueClaim(accountA, reviewed);
  const responses = await Promise.all([1, 2].map(() => h.call('/account/migration/claim', {email: accountA, claim: approved})));
  assert.deepEqual(responses.map(r => r.status).sort(), [202, 400]);
  assert.equal(h.storage.db.prepare('SELECT COUNT(*) AS n FROM account').get().n, 1);
  await h.legacyUsers.put(one(accountA), oldRecord(accountA));
  const second = await h.registry().issueClaim(accountA, reviewed);
  assert.equal((await h.call('/account/migration/claim', {email: accountA, claim: second}, {ip: '198.51.100.22'})).status, 400);
  assert.deepEqual(JSON.parse(h.storage.db.prepare('SELECT data FROM account WHERE email=?').get(accountA).data), {changed: true});
});

test('échec partiel, reprise de l’effacement, restauration isolée et retour arrière sans anciens droits ni sessions', async () => {
  const h = harness();
  await inventory(h);
  const key = crypto.getRandomValues(new Uint8Array(32));
  const now = Date.now();
  const archive = await sealKvBackup({USERS: h.legacyUsers, SUBS: h.legacySubs}, key, now, 86400000);
  const statsSnapshot = h.stats.db.prepare('SELECT * FROM usage_days').all();
  const interrupted = {USERS: kv([], 2), SUBS: kv()};
  await assert.rejects(restoreKvBackup(archive, key, interrupted, h.registry(), now), /simulated write failure/);
  await assert.rejects(restoreKvBackup(archive, key, interrupted, h.registry(), now), /empty targets/);
  assert.equal(await h.legacyUsers.get(one(accountA)), oldRecord(accountA));
  const a = await activate(h, accountA, '198.51.100.15');
  const b = await activate(h, accountB, '198.51.100.16');
  const accountIdB = await accountIdentity(accountB, created);
  assert.equal(await h.registry().approvePush(accountB, created, otherPush, {...verifiedDevice, fingerprint: await legacyFingerprint(push)}), true);
  const updated = {...profile, names: {'42': 'Edited after cutover'}};
  assert.equal((await h.call('/account', {data: updated}, {token: a})).status, 200);
  assert.equal((await h.call('/plus/claim', {}, {token: a})).status, 200);
  assert.equal((await h.call('/account/delete', {password}, {token: b})).status, 202);
  h.legacySubs.failNextDelete(otherPush);
  const code = h.mails.get(accountB + ':delete');
  assert.equal((await h.call('/account/confirm-delete', {code}, {ip: '198.51.100.16'})).status, 503);
  assert.equal(await h.registry().hasAccount(accountB), true);
  assert.equal(await h.registry().hasAccountIdentity(accountIdB), true);
  assert.equal(await h.registry().hasPushKey(otherPush), true);
  assert.equal((await h.call('/account', undefined, {token: b})).status, 401);
  assert.throws(() => h.ledger.status(accountIdB, now), /account_erased/);
  h.ledger.saveStripeSubscription('sub_late_fixture', accountIdB, {status: 'active', until: now + 86400000,
    plan: 'month', periodEnd: now + 86400000}, 'evt_late_fixture', now);
  assert.equal(h.ledger.billingDetails(accountIdB), null);
  h.restartRegistry();
  let result;
  for (let attempt = 0; attempt < 5; attempt++) {
    result = await h.accounts.resumeDeletion(accountB, created);
    if (result.ok) break;
  }
  assert.equal(result.status, 200);
  assert.equal(await h.legacyUsers.get(one(accountB)), null);
  assert.equal(await h.legacyUsers.get(oldSession), null);
  assert.equal((await h.legacyUsers.list({prefix: 'session:'})).keys.length, 0);
  assert.equal(await h.legacySubs.get(otherPush), null);
  assert.equal(await h.legacySubs.get(unknownPush), push);
  await assert.rejects(h.registry().issueClaim(accountB, reviewed));
  const target = {USERS: kv(), SUBS: kv()};
  assert.deepEqual(await restoreKvBackup(archive, key, target, h.registry(), now), {accounts: 2, subscriptions: 2});
  assert.equal(await target.USERS.get(one(accountB)), null);
  assert.equal(await target.USERS.get(oldSession), null);
  assert.equal(await target.SUBS.get(otherPush), null);
  assert.equal(await target.SUBS.get(unknownPush), push);
  // Reconcile isolated D1 snapshot using the independent deletion register.
  const restoredStats = sqlite();
  restoredStats.db.exec('CREATE TABLE usage_days(uid TEXT,jour TEXT,pays TEXT,email TEXT,ville TEXT,PRIMARY KEY(uid,jour))');
  for (const record of statsSnapshot) if (!record.email || !await h.registry().hasAccount(record.email)) {
    restoredStats.db.prepare('INSERT INTO usage_days VALUES (?,?,?,?,?)').run(record.uid, record.jour, record.pays, record.email, record.ville);
  }
  h.env.LEGACY_USERS = target.USERS; h.env.LEGACY_SUBS = target.SUBS; h.env.DB_STATS = d1(restoredStats.db);
  h.restartRegistry();
  // Rollback the legacy snapshot, never the authoritative secure state.
  assert.deepEqual((await (await h.call('/account', undefined, {token: a})).json()).data, updated);
  assert.equal((await (await h.call('/plus/status', {}, {token: a})).json()).credits, 6);
  assert.equal((await h.call('/login', {email: accountB, password}, {ip: '198.51.100.17'})).status, 401);
  assert.equal((await h.call('/account', undefined, {token: b})).status, 401);
  assert.equal(restoredStats.db.prepare('SELECT COUNT(*) AS n FROM usage_days WHERE email=?').get(accountB).n, 0);
  assert.equal((await h.call('/register', {email: accountB}, {ip: '198.51.100.17'})).status, 202);
  assert.ok(h.mails.get(accountB + ':verify')); // re-registration, not resurrection
});

test('prix FR ES IT à partir du code intégré, limites et refus d’origine, sans réseau réel', async t => {
  const h = harness();
  const originalFetch = globalThis.fetch, originalCaches = globalThis.caches;
  t.after(() => { globalThis.fetch = originalFetch; globalThis.caches = originalCaches; });
  let calls = 0;
  globalThis.caches = {default: {async match() {return null;}, async put() {}}};
  globalThis.fetch = async input => {
    calls++;
    const url = new URL(input);
    if (url.hostname === 'data.economie.gouv.fr') return Response.json({results: [{id: 'fr-fixture', gazole_prix: 1.6}]});
    assert.equal(url.hostname, 'sedeaplicaciones.minetur.gob.es');
    return Response.json({ListaEESSPrecio: [{IDEESS: 'es-fixture', Latitud: '40,4168', 'Longitud (WGS84)': '-3,7038', 'Precio Gasoleo A': '1,50'}]});
  };
  for (const [path, field, id, expected] of [
    ['/?lat=48.85&lon=2.35', 'gazole_prix', 'fr-fixture', 1.6],
    ['/es?lat=40.4168&lon=-3.7038', 'gasoleoA_prix', 'es-fixture', 1.5],
    ['/it?lat=41.9&lon=12.5', 'benzina_prix', 'it-fixture', 1.7],
  ]) {
    const res = await h.call(path);
    assert.equal(res.status, 200);
    const result = (await res.json()).results[0];
    assert.equal(result.id, id); assert.equal(result[field], expected);
  }
  assert.ok(calls <= 7);
  const before = calls;
  for (const path of ['/?lat=48.85&lon=2.35&dist=99999', '/es?lat=99&lon=2', '/it?lat=41&lon=12&limit=999', '/es?lat=&lon=2']) assert.equal((await h.call(path)).status, 400);
  assert.equal(calls, before);
});
