import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {Accounts} from '../src/accounts.mjs';
import {LegacyRegistry, legacyFingerprint} from '../src/legacy-registry.mjs';
import {migrationProxyFetch} from '../src/migration-proxy.mjs';
import {PlusLedger} from '../src/ledger.mjs';
import {handleRequest} from '../src/http.mjs';
import {accountIdentity} from '../src/proxy.mjs';
import {sealKvBackup, restoreKvBackup} from '../src/kv-backup.mjs';
import {activityRetentionStart} from '../src/admin-activity.mjs';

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
  return {batch: statements => Promise.all(statements.map(statement => statement.run())), prepare(query) {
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

function harness(scopedProfiles = false) {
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
  const settings = {scopedProfiles, deliver: async (email, code, kind) => mails.set(email + ':' + kind, code),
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
    DB_STATS: d1(stats.db), DB_ITALIE: d1(italy.db), ADMIN_SECRET: adminSecret, PLUS_ADMIN_TOKEN: adminSecret,
    SECURE_ACCOUNTS: binding(() => ({fetch: (url, options) => accounts.fetch(new Request(url, options)),
      adminAccounts: cursor => accounts.adminAccounts(cursor)})),
    MIGRATION_REGISTRY: binding(() => ({
      hasAccount: email => registry.hasAccount(email), hasAccountIdentity: id => registry.hasAccountIdentity(id),
      signupAllowed: email => registry.signupAllowed(email),
      requestReview: (...args) => registry.requestReview(...args),
      adminLegacyAccounts: cursor => registry.adminLegacyAccounts(cursor),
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
async function issue(h, email) {
  const evidence = crypto.randomUUID(), reviewer = crypto.randomUUID();
  const reviewId = await h.registry().requestReview(email);
  assert.equal(await h.registry().resolveReview(email, reviewId, {decision: 'approved', proofClass: 'documented_prior_control', evidence, reviewer}), true);
  return h.registry().issueClaim(email, {method: 'independent_review', evidence, reviewId});
}
async function inventory(h) {
  assert.equal(await h.registry().signupAllowed('new@example.invalid'), false);
  assert.equal(await h.registry().inventoryStep(), true);
  assert.equal(await h.registry().signupAllowed('new@example.invalid'), true);
  assert.equal(await h.registry().signupAllowed(accountA), false);
}
async function activate(h, email, ip) {
  const token = await issue(h, email);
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
  const wrong = await issue(h, accountA);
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
  assert.equal((await a.json()).credits, 11);
  assert.equal((await (await h.call('/plus/status', {}, {token: tokenB})).json()).credits, 10);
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
  const scheduledUpdate = {...JSON.parse(push), historique: {'42': [{d: '2026-12-10', e: -5}]}};
  await h.legacySubs.put(oldPush, JSON.stringify({...scheduledUpdate, rayon: 10}));
  assert.equal(await h.registry().verifiedAlert(accountA, created, oldPush), null);
  await h.legacySubs.put(oldPush, JSON.stringify(scheduledUpdate));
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
  assert.equal(h.ledger.status(identityA, Date.now(), created).credits, 11);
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
  assert.equal((await h.call('/admin/users', {source:'legacy', cursor:''})).status, 403);
  const {accounts: historicalAccounts} = await (await h.call('/admin/users', {source:'legacy', cursor:''}, {admin: adminSecret})).json();
  const historicalA = historicalAccounts.find(account => account.email === accountA);
  assert.deepEqual(historicalA, {email:accountA, created, countries:['france'], historicalCity:'private', historicalCountry:'france'});
  const {accounts: currentAccounts} = await (await h.call('/admin/users', {source:'current', cursor:''}, {admin: adminSecret})).json();
  assert.ok(currentAccounts.some(account => account.email === accountA));
  assert.equal((await h.call('/admin/day-users', undefined, {admin: adminSecret})).status, 410);
  const statsResponse = await h.call('/admin/stats', undefined, {admin: adminSecret});
  assert.equal(statsResponse.status, 200);
  const result = await statsResponse.json();
  assert.equal(result.visits, 3);
  assert.equal(result.historicalDevices, 2);
  assert.equal(result.last30.at(-1).countries.italie, 1);
  assert.equal((await h.call('/track', {}, {origin: 'https://attacker.example.invalid'})).status, 403);
  assert.equal((await h.call('/account/migration/claim', {email: accountA, claim: 'a'.repeat(64)}, {origin: 'https://attacker.example.invalid'})).status, 403);
});

test('les codes offerts exigent la clé admin et fonctionnent sans ouvrir Stripe', async () => {
  const h = harness();
  const options = {months: 6, maxUses: 1, deadline: null};
  assert.equal((await h.call('/plus/issue', options)).status, 403);
  assert.equal((await h.call('/plus/issue', options, {admin: 'x'.repeat(48)})).status, 403);
  const issue = await h.call('/plus/issue', options, {admin: adminSecret});
  assert.equal(issue.status, 201);
  assert.equal(typeof (await issue.json()).code, 'string');
  assert.equal((await h.call('/plus/checkout', {plan:'month'})).status, 404);
});

test('le tableau distingue le filtre France, les anonymes et les connexions répétées', async () => {
  const h = harness(true);
  h.stats.db.exec(readFileSync(new URL('../admin-activity.sql', import.meta.url), 'utf8'));
  h.env.ADMIN_ACTIVITY = '1';
  await inventory(h);
  const token = await activate(h, accountA, '198.51.100.41');
  const visit = (uid, pays, token) => h.call('/track', {uid, pays, visit:true, email:accountB}, {token});
  for (const [uid, pays, accountToken] of [
    ['anonymous-fixture','france'], ['anonymous-fixture','france'],
    ['signed-in-fixture','france',token], ['anonymous-fixture','espagne'],
  ]) assert.equal((await visit(uid, pays, accountToken)).status, 200);
  const fetchOverview = async (path, admin = adminSecret) => h.call(path, undefined, {admin});
  assert.equal((await fetchOverview('/admin/overview', 'incorrect')).status, 403);
  const france = await (await fetchOverview('/admin/overview')).json();
  assert.equal(france.daily.devices, 2);
  assert.equal(france.daily.connections, 3);
  assert.equal(france.daily.anonymous, 1);
  assert.equal(france.daily.anonymousConnections, 2);
  assert.deepEqual(france.people, [{email:accountA, devices:1, connections:1}]);
  assert.equal(france.days.length, 366);
  const spain = await (await fetchOverview('/admin/overview?scope=espagne')).json();
  assert.equal(spain.daily.devices, 1);
  assert.deepEqual(spain.people, []);
  const total = await (await fetchOverview('/admin/overview?scope=total')).json();
  assert.equal(total.daily.devices, 3);
  assert.equal(total.daily.connections, 4);
  for (let i = 0; i < 16; i++) {
    const response = await fetchOverview('/admin/activity-users?scope=france&day=' + france.today);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).people[0].email, accountA);
  }
  assert.equal((await fetchOverview('/admin/activity-users?day=2026-02-31')).status, 400);
  const anonymous = await (await fetchOverview('/admin/overview?rows=devices')).json();
  assert.deepEqual(anonymous.people, [{email:accountA,connections:1}, {email:null,connections:2}]);
  assert.equal((await h.call('/track', {uid:'anonymous-fixture',pays:'france',identify:true}, {token})).status, 200);
  const attributed = await (await fetchOverview('/admin/overview?rows=devices')).json();
  assert.equal(attributed.daily.connections, 3);
  assert.deepEqual(attributed.people.map(row => row.email), [accountA,accountA]);
  const old = await (await fetchOverview('/admin/activity-users?rows=devices&day=2026-11-01')).json();
  assert.deepEqual(old.people, [{email:null,connections:null}, {email:null,connections:null}]);
});

test('le classement annuel additionne les jours par compte et non les appareils ou les versions', async () => {
  const h = harness(true);
  h.stats.db.exec(readFileSync(new URL('../admin-activity.sql', import.meta.url), 'utf8'));
  h.env.ADMIN_ACTIVITY = h.env.ADMIN_ACTIVITY_HISTORY = '1';
  await inventory(h);
  const tokenA = await activate(h, accountA, '198.51.100.41');
  const tokenB = await activate(h, accountB, '198.51.100.42');
  for (const [uid, pays, token] of [
    ['shared-fixture','france',tokenA], ['shared-fixture','france',tokenB],
    ['separate-fixture','espagne',tokenA], ['anonymous-fixture','france',undefined],
  ]) assert.equal((await h.call('/track', {uid,pays,visit:true}, {token})).status, 200);
  const year = new Date().getUTCFullYear();
  const insert = h.stats.db.prepare('INSERT INTO admin_account_days VALUES (?, ?, ?)');
  const previousDay = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  insert.run(accountA, previousDay, 'france');
  insert.run(accountA, previousDay, 'espagne');
  insert.run(accountA, (year - 2) + '-01-01', 'france');
  const ranking = '/admin/activity-ranking?scope=total';
  assert.equal((await h.call(ranking)).status, 403);
  assert.equal((await h.call(ranking+'&year='+(year-2),undefined,{admin:adminSecret})).status, 400);
  const result = await (await h.call(ranking,undefined,{admin:adminSecret})).json();
  const daysA = previousDay.startsWith(String(year)) ? 2 : 1;
  assert.deepEqual(result.accounts, [{email:accountB,rank:daysA,days:1},{email:accountA,rank:1,days:daysA}]
    .sort((a,b) => a.rank-b.rank || a.email.localeCompare(b.email)));
  const spain = await (await h.call('/admin/activity-ranking?scope=espagne',undefined,{admin:adminSecret})).json();
  assert.deepEqual(spain.accounts, [{email:accountA,rank:1,days:daysA}]);
  assert.equal(activityRetentionStart(Date.parse('2024-02-29T05:10:00Z'),true),'2023-03-01');
});

test('le registre des codes expose les dates, les avantages et les activations uniquement à l’admin', async () => {
  const h = harness(true);
  await inventory(h);
  const token = await activate(h, accountA, '198.51.100.42');
  const gift = await (await h.call('/plus/issue', {months:12,maxUses:2}, {admin:adminSecret})).json();
  assert.equal((await h.call('/plus/redeem', {code:gift.code,email:accountB}, {token})).status, 200);
  assert.equal((await h.call('/plus/gifts', {})).status, 403);
  const list = await (await h.call('/plus/gifts', {}, {admin:adminSecret})).json();
  assert.equal(list.codes[0].months, 12);
  assert.equal(list.codes[0].usesLeft, 1);
  assert.ok(list.codes[0].created > 0);
  assert.equal('code' in list.codes[0], false);
  const detail = await (await h.call('/plus/gifts/uses', {id:list.codes[0].id}, {admin:adminSecret})).json();
  assert.equal(detail.uses[0].email, accountA);
  assert.ok(detail.uses[0].used > 0);
});

test('un compte et son solde sont partagés entre FR ES IT sans écraser les profils ou les alertes des autres pays', async()=>{
  const h=harness(true);await inventory(h);
  const token=await activate(h,accountA,'198.51.100.41');
  const get=async country=>(await (await h.call('/account?country='+country,undefined,{token})).json()).data;
  assert.deepEqual(await get('france'),profile);
  assert.deepEqual((await get('espagne')).favs,{});
  const es={favs:{'42':true},names:{'42':'Espagne'},reps:[],prefs:{fu:'GasoleoA',ra:10}};
  const it={favs:{'42':true},names:{'42':'Italie'},reps:[],prefs:{fu:'benzina',ra:5}};
  for(const [country,data] of [['espagne',es],['italie',it]]) {
    assert.equal((await h.call('/account',{country,data},{token})).status,200);
    assert.deepEqual(await get(country),data);
  }
  assert.deepEqual(await get('france'),profile);
  assert.equal((await h.call('/account',{data:{}},{token})).status,400);
  const account=await accountIdentity(accountA,created);
  for(const [country,carburant,lat,lon] of [['france','E10',48.8,2.3],['espagne','GasoleoA',40.4,-3.7],['italie','benzina',41.9,12.5]]){
    const id=crypto.randomUUID(),settings={name:country,country,carburant,lat,lon,rayon:5,seuil:3};
    h.ledger.addAlert(account,id,settings,Date.now(),created,true,true);
    h.ledger.addAlert(account,id,settings,Date.now(),created,true,true);
    assert.throws(()=>h.ledger.editAlert(account,id,{...settings,country:'other'},true));
  }
  assert.equal((await (await h.call('/plus/status',{}, {token})).json()).credits,7);
  assert.equal(h.ledger.alerts(account,Date.now(),created,true).length,3);
  assert.throws(()=>h.ledger.addAlert(account,crypto.randomUUID(),{name:'invalid',country:'italie',carburant:'Gazole',lat:41.9,lon:12.5,rayon:5,seuil:3},Date.now(),created,true,true));
  assert.equal(h.ledger.status(account,Date.now(),created).credits,7);
});

test('un profil historique sans pays demeure intact jusqu’au choix explicite de son propriétaire',async()=>{
  const h=harness(true);await inventory(h);
  const legacy={favs:{'99':true},names:{'99':'Original'},reps:[],prefs:{}};
  await h.legacyUsers.put(one(accountA),JSON.stringify({email:accountA,cree:created,donnees:legacy}));
  const token=await activate(h,accountA,'198.51.100.42');
  const first=await (await h.call('/account?country=italie',undefined,{token})).json();
  assert.equal(first.historicalPending,true);assert.equal(first.countryNeedsDecision,true);assert.deepEqual(first.data.favs,{});
  assert.equal((await h.call('/account',{country:'italie',data:{favs:{}}},{token})).status,409);
  const blank=await (await h.call('/account/adopt-profile',{country:'espagne',mode:'fresh'},{token})).json();
  assert.equal(blank.historicalPending,true);assert.equal(blank.countryNeedsDecision,false);assert.deepEqual(blank.data.favs,{});
  assert.equal((await h.call('/account',{country:'espagne',data:{favs:{'55':true}}},{token})).status,200);
  assert.equal((await h.call('/account/adopt-profile',{country:'italie'})).status,401);
  const adopted=await (await h.call('/account/adopt-profile',{country:'italie'},{token})).json();
  assert.deepEqual(adopted.data,legacy);
  assert.equal((await h.call('/account/adopt-profile',{country:'france'},{token})).status,409);
  assert.deepEqual(JSON.parse(h.storage.db.prepare('SELECT data FROM account WHERE email=?').get(accountA).data).favs,legacy.favs);
});

test('un enregistrement modifié, une revendication concurrente ou une collision ne remplace jamais un profil', async () => {
  const h = harness();
  await inventory(h);
  const token = await issue(h, accountA);
  await h.legacyUsers.put(one(accountA), JSON.stringify({email: accountA, cree: created, donnees: {changed: true}}));
  assert.equal((await h.call('/account/migration/claim', {email: accountA, claim: token})).status, 400);
  assert.equal(h.storage.db.prepare('SELECT COUNT(*) AS n FROM account').get().n, 0);
  const approved = await issue(h, accountA);
  const responses = await Promise.all([1, 2].map(() => h.call('/account/migration/claim', {email: accountA, claim: approved})));
  assert.deepEqual(responses.map(r => r.status).sort(), [202, 400]);
  assert.equal(h.storage.db.prepare('SELECT COUNT(*) AS n FROM account').get().n, 1);
  await h.legacyUsers.put(one(accountA), oldRecord(accountA));
  const second = await issue(h, accountA);
  assert.equal((await h.call('/account/migration/claim', {email: accountA, claim: second}, {ip: '198.51.100.22'})).status, 400);
  assert.deepEqual(JSON.parse(h.storage.db.prepare('SELECT data FROM account WHERE email=?').get(accountA).data), {changed: true});
});

test('le recours ne confirme pas l’existence du compte et exige une deuxième revue indépendante', async () => {
  const h = harness(); await inventory(h);
  const actor = crypto.randomUUID(), other = crypto.randomUUID(), evidence = crypto.randomUUID();
  const first = await h.call('/account/migration/review', {email: accountA, kind: 'review'});
  const unknown = await h.call('/account/migration/review', {email: 'none@example.invalid', kind: 'review'});
  assert.equal(first.status, 202); assert.equal(unknown.status, 202);
  const {reference} = await first.json();
  assert.equal(await h.registry().resolveReview(accountA, reference, {decision:'approved', proofClass:'mailbox', evidence, reviewer:actor}), false);
  assert.equal(await h.registry().resolveReview(accountA, reference, {decision:'rejected', reviewer:actor}), true);
  const resubmitted=await h.registry().requestReview(accountA,'review');
  assert.equal(await h.registry().resolveReview(accountA,resubmitted,{decision:'approved',proofClass:'verified_device_control',evidence,reviewer:actor}),false);
  const appeal = await (await h.call('/account/migration/review', {email:accountA, kind:'appeal', parent: reference})).json();
  assert.equal(await h.registry().resolveReview(accountA, appeal.reference, {decision:'approved', proofClass:'verified_device_control', evidence, reviewer:actor}), false);
  assert.equal(await h.registry().resolveReview(accountA, appeal.reference, {decision:'approved', proofClass:'verified_device_control', evidence, reviewer:other}), true);
  const proof = {method:'independent_review', evidence, reviewId:appeal.reference};
  assert.match(await h.registry().issueClaim(accountA, proof), /^[a-f0-9]{64}$/);
  await assert.rejects(h.registry().issueClaim(accountA, proof));
});

test('échec partiel, reprise de l’effacement, restauration isolée et retour arrière sans anciens droits ni sessions', async () => {
  const h = harness();
  await inventory(h);
  const key = crypto.getRandomValues(new Uint8Array(32));
  const now = Date.now();
  const archive = await sealKvBackup({USERS: h.legacyUsers, SUBS: h.legacySubs}, key, now, 86400000);
  const statsSnapshot = h.stats.db.prepare('SELECT * FROM usage_days').all();
  const interrupted = {USERS: kv([], 2), SUBS: kv()};
  const partialIds={USERS:'1'.repeat(32),SUBS:'2'.repeat(32)};
  interrupted.USERS.list=async()=>({keys:[],list_complete:true}); // simulate eventual consistency
  await assert.rejects(restoreKvBackup(archive, key, interrupted, h.registry(), now,partialIds), /simulated write failure/);
  h.restartRegistry();
  await assert.rejects(restoreKvBackup(archive, key, interrupted, h.registry(), now,partialIds), /already reserved/);
  await assert.rejects(restoreKvBackup(archive, key, interrupted, h.registry(), now,{USERS:partialIds.USERS,SUBS:'5'.repeat(32)}), /already reserved/);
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
  assert.deepEqual(await restoreKvBackup(archive, key, target, h.registry(), now,{USERS:'3'.repeat(32),SUBS:'4'.repeat(32)}), {accounts: 2, subscriptions: 2});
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
  assert.equal((await (await h.call('/plus/status', {}, {token: a})).json()).credits, 11);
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

test('la publication des nouveaux comptes exige les liaisons et un inventaire terminé', async () => {
  let inventoried = false;
  const env = {
    PROXY_RELEASE_READY: '1', SECURE_ACCOUNTS: {}, LEGACY_USERS: {}, LEGACY_SUBS: {},
    DB_STATS: {}, DB_ITALIE: {}, PLUS: {}, VERIFICATION_MAIL: {},
    MIGRATION_REGISTRY: {getByName: () => ({inventoryReady: async () => inventoried})},
  };
  const readiness = overrides => migrationProxyFetch(new Request(fixtureOrigin + '/release-ready'), {...env, ...overrides});
  assert.equal((await readiness()).status, 503);
  inventoried = true;
  assert.equal((await readiness({VERIFICATION_MAIL: undefined})).status, 503);
  assert.equal((await readiness({REHEARSAL_FIXTURE_ONLY: '1'})).status, 503);
  assert.equal((await readiness({PROXY_RELEASE_READY: '0'})).status, 503);
  const ready = await readiness();
  assert.equal(ready.status, 200);
  assert.deepEqual(await ready.json(), {ready: true});
});

test('un invité retrouve ses crédits et peut ouvrir un Radar sans droits de compte', async t => {
  const h = harness();
  assert.equal((await h.call('/plus/guest', {})).status, 404);
  h.env.PLUS_GUEST_CREDITS = '1';
  h.env.MIGRATION_REGISTRY_SECRET = 'c'.repeat(64);
  h.env.PLUS_BILLING_LIVE = '1';
  const flags = {PLUS_RADAR_PREVIEW: '1', PLUS_TRIP_PREVIEW: '1', PLUS_REWARD_SIMULATION: '1', PLUS_BILLING_TEST: '1'};
  let now = Date.now();
  const privateCall = (action, data, auth, preview = false) => handleRequest(new Request(fixtureOrigin + action, {
    method: 'POST', headers: auth ? {Authorization: 'Bearer ' + auth} : {}, body: JSON.stringify(data),
  }), h.ledger, adminSecret, now, flags, () => now, preview);
  h.env.PLUS = {fetch: (input, init) => handleRequest(new Request(input, init), h.ledger, adminSecret, now, flags)};
  const issue = await h.call('/plus/guest', {});
  assert.equal(issue.status, 201);
  const {token} = await issue.json();
  const use = (action, data = {}) => h.call('/plus/' + action, data, {token});
  const getBalance = async () => (await (await use('status')).json()).credits;
  assert.equal(await getBalance(), 10);
  assert.equal((await h.call('/plus/status', {}, {token: token.slice(0, -1) + (token.endsWith('0') ? '1' : '0')})).status, 401);
  for (const action of ['preview', 'redeem', 'checkout', 'portal', 'alerts/add', 'analysis']) {
    assert.equal((await use(action)).status, 401);
  }
  assert.equal((await use('simulation/start')).status, 404);
  assert.equal((await h.call('/account', undefined, {token})).status, 401);

  const params = {lat: 48.8566, lon: 2.3522, radius: 5, fuel: 'E10'};
  t.mock.method(globalThis, 'fetch', async input => {
    const url = new URL(input);
    if (url.hostname === 'data.economie.gouv.fr') return Response.json({results: [
      {id: '94160001', geom: {lat: 48.81, lon: 2.31}, e10_prix: 1.65},
      {id: '94160002', geom: {lat: 48.85, lon: 2.35}, e10_prix: 1.75},
    ]});
    const route = {distance: 5000, duration: 600, geometry: {coordinates: [[2.3, 48.8], [2.4, 48.9]]}};
    return Response.json(url.hostname === 'data.geopf.fr' ? route : {routes: [route]});
  });
  assert.equal((await use('radar', {params})).status, 409);
  const firstSearch = await use('radar', {params, activate: true});
  assert.equal(firstSearch.status, 200);
  assert.equal((await firstSearch.json()).credits, 9);
  assert.equal((await (await use('radar', {params})).json()).credits, 9);
  assert.equal(await getBalance(), 9);

  const tripParams = {origin: {lat: 48.8, lon: 2.3}, destination: {lat: 48.9, lon: 2.4},
    fuel: 'E10', liters: 42, consumption: 6};
  const trip = {id: crypto.randomUUID(), params: tripParams, confirm: false};
  assert.equal((await use('trip/available', {params: tripParams})).status, 200);
  assert.equal((await use('trip', trip)).status, 409);
  trip.confirm = true;
  const computed = await use('trip', trip);
  assert.equal(computed.status, 200);
  assert.equal((await computed.json()).credits, 8);
  assert.equal((await (await use('trip', trip)).json()).credits, 8);

  const account = 'guest:' + token.split('.')[1];
  const event = {account, event: 'verified-fixture-ad'};
  assert.equal((await privateCall('/reward', event)).status, 403);
  assert.equal((await (await privateCall('/reward', event, adminSecret)).json()).rewarded, true);
  assert.equal((await (await privateCall('/reward', event, adminSecret)).json()).rewarded, false);
  assert.equal(await getBalance(), 9);
  const ad = await (await privateCall('/simulation/start', {account}, null, true)).json();
  assert.ok(ad.id);
  now += 60_000;
  const demo = await (await privateCall('/simulation/finish', {account, id: ad.id}, null, true)).json();
  assert.equal(demo.rewarded, true);
  assert.equal(await getBalance(), 10);
});
