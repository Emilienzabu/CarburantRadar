import {closeContest} from '../src/contest-auto.mjs';
import {contestWindow, registerContest} from '../src/contest.mjs';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {test} from 'node:test';
import {createHmac} from 'node:crypto';
import {PlusLedger} from '../src/ledger.mjs';
import {handleRequest} from '../src/http.mjs';
import stripeIngress from '../src/stripe-ingress.mjs';
import {migrationProxyFetch} from '../src/migration-proxy.mjs';
import {eraseBillingAccount, verifyBillingPrices} from '../src/billing.mjs';
import {forwardPlus} from '../src/proxy.mjs';
import {deliverExtraAlerts} from '../src/scheduled-alerts.mjs';
import {nearby} from '../src/advanced.mjs';

const start = Date.parse('2026-11-26T22:59:59Z');
const tomorrow = start + 1000;
const adminToken = 'test-secret-with-more-than-32-characters';
const alertPreview = {PLUS_ALERTS_PREVIEW: '1', PLUS_ALERTS_DELIVERY: '1'};
const fixtureAlert = {
  name: 'Travail', lat: 48.8, lon: 2.3, carburant: 'E10', rayon: 5, seuil: 3,
  sub: {endpoint: 'https://fcm.googleapis.com/fcm/send/fixture',
    keys: {p256dh: 'A'.repeat(87), auth: 'B'.repeat(22)}},
};

function ledger(db = new DatabaseSync(':memory:'), freeAccess = false) {
  const sql = {
    exec(query, ...values) {
      if (query.startsWith('\n')) return db.exec(query);
      const statement = db.prepare(query);
      if (statement.columns().length) return {toArray: () => statement.all(...values)};
      return {rowsWritten: Number(statement.run(...values).changes)};
    },
  };
  return new PlusLedger(sql, callback => {
    db.exec('BEGIN');
    try {
      const value = callback();
      db.exec('COMMIT');
      return value;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }, freeAccess ? 0 : 5, {freeAccess});
}

test('accès gratuit à solde nul sans abonnement, débit ni minuterie', () => {
  const store = ledger(undefined, true);
  for (const delay of [0, 1000000, 90000000]) {
    const now = start + delay;
    store.checkRadar('a', now, start, false);
    store.completeRadar('a', now, start, true, true);
    assert.equal(store.radar('a', now).expires, null);
    store.unlockAnalysis('a', now, start);
    assert.equal(store.analysis('a', now).expires, null);
  }
  store.saveTripResult('a', crypto.randomUUID(), 'params', {ok:true}, start, start, false);
  store.addAlert('a', crypto.randomUUID(), fixtureAlert, start, start, false);
  assert.equal(store.alerts('a', start, start)[0].active, true);
  assert.equal(store.status('a', start, start).credits, 0);
  assert.equal(store.status('a', start, start).plus.active, false);
  assert.deepEqual(store.history('a'), []);
});

function request(path, body, headers = {}) {
  return new Request('https://example.test' + path, {method: 'POST', headers, body: JSON.stringify(body)});
}

test('première récupération immédiate puis délai glissant de 24 heures', () => {
  const store = ledger();
  assert.equal(store.status('a', start, start).credits, 5);
  assert.equal(store.status('a', start, start).nextClaimAt, null);
  assert.equal(store.claim('a', start, start).claimed, true);
  assert.equal(store.claim('a', tomorrow, start).claimed, false);
  assert.equal(store.claim('a', start + 86399999).claimed, false);
  assert.equal(store.claim('a', start + 86400000).credits, 7);
  assert.equal(store.status('a', start + 86400000).nextClaimAt, start + 172800000);
});

test('la migration conserve les soldes et retrouve l’heure des anciennes récupérations', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE member(account TEXT PRIMARY KEY, credits INTEGER, last_claim TEXT NOT NULL,
    gift_until INTEGER, gift_lifetime INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE credit_entry(id INTEGER PRIMARY KEY, account TEXT, amount INTEGER, reason TEXT, time INTEGER);
    INSERT INTO member(account, credits, last_claim) VALUES ('a', 4, '2026-11-26'), ('b', 8, '2026-11-26');
    INSERT INTO credit_entry(account, amount, reason, time) VALUES ('b', 1, 'daily', ${start});`);
  const store = ledger(db);
  assert.equal(store.status('a', tomorrow).nextClaimAt, null);
  assert.equal(store.status('a', tomorrow).credits, 4);
  assert.equal(store.status('b', tomorrow).lastClaimAt, start);
  assert.equal(store.status('b', tomorrow).credits, 8);
});

test('deux demandes simultanées de crédit quotidien ne donnent qu’un crédit', async () => {
  const store = ledger();
  const claim = () => handleRequest(request('/claim', {account: 'a', created: start, credits: 100}), store, adminToken, tomorrow);
  const results = await Promise.all([claim(), claim()].map(async response => (await response).json()));
  assert.equal(results.filter(result => result.claimed).length, 1);
  assert.ok(results.every(result => result.credits === 6 && !result.canClaimToday));
  assert.equal(store.history('a').length, 1);
});

test('un code temporaire affiche son échéance puis expire sans changer le solde', async () => {
  const store = ledger();
  const today = Date.parse('2026-08-31T12:00:00Z');
  const {code} = await store.issue({months: 6, maxUses: 1}, today);
  const preview = await store.preview('a', code.toLowerCase(), today);
  const end = Date.parse('2027-02-28T12:00:00Z');
  assert.deepEqual(preview, {months: 6, lifetime: false, until: end});
  assert.equal(store.status('a', today).plus.active, false);
  assert.equal((await store.redeem('a', code, today)).plus.until, end);
  assert.equal(store.status('a', end - 1).plus.active, true);
  assert.equal(store.status('a', end).plus.active, false);
  assert.equal(store.status('a', end).credits, 5);
});

test('la dernière utilisation ne peut servir qu’une fois, même en parallèle', async () => {
  const store = ledger();
  const {code} = await store.issue({months: 12, maxUses: 1}, start);
  await Promise.all(['a', 'b'].map(account => store.preview(account, code, start)));
  const results = await Promise.allSettled(['a', 'b'].map(account => store.redeem(account, code, start)));
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.find(result => result.status === 'rejected').reason.code, 'code_used_up');
  const winner = results[0].status === 'fulfilled' ? 'a' : 'b';
  await assert.rejects(store.redeem(winner, code, start), {code: 'code_used'});
});

test('les codes respectent date limite, durée et accès à vie', async () => {
  const store = ledger();
  await assert.rejects(store.issue({months: 0, maxUses: 2}, start), {code: 'gift_settings_invalid'});
  const oneMonth = await store.issue({months: 1, maxUses: 1}, start);
  const activated = await store.redeem('one-month', oneMonth.code, start);
  const expectedEnd = new Date(start);
  expectedEnd.setUTCMonth(expectedEnd.getUTCMonth() + 1);
  assert.equal(activated.plus.until, expectedEnd.getTime());
  const timed = await store.issue({months: 12, maxUses: 2, deadline: tomorrow}, start);
  await assert.rejects(store.redeem('a', timed.code, tomorrow), {code: 'code_expired'});
  const other = await store.issue({months: 6, maxUses: 2}, start);
  const first = await store.redeem('a', other.code, start);
  const extended = await store.redeem('a', timed.code, start);
  assert.equal(extended.plus.until, Date.parse('2028-05-26T22:59:59Z'));
  assert.ok(extended.plus.until > first.plus.until);
  const forever = await store.issue({months: null, maxUses: 1}, start);
  await store.redeem('a', forever.code, start);
  assert.deepEqual(store.status('a', Date.parse('2050-01-01')).plus, {active: true, lifetime: true, until: null});
  await assert.rejects(store.redeem('a', other.code, start), {code: 'code_used'});
});

test('le proxy ne fait confiance qu’à la session et contrôle la création des codes', async () => {
  const store = ledger();
  const kv = new Map([
    ['session:one', 'a@example.test'], ['session:two', 'a@example.test'],
    ['session:missing', 'missing@example.test'],
    ['user:a@example.test', JSON.stringify({cree: start})],
  ]);
  const env = {
    PLUS_ADMIN_TOKEN: adminToken,
    USERS: {get: async key => kv.get(key)},
    PLUS: {fetch: (url, init) => handleRequest(new Request(url, init), store, adminToken, tomorrow)},
  };
  const auth = (req, env) => env.USERS.get('session:' + req.headers.get('authorization'));
  const isAdmin = req => req.headers.get('x-admin-key') === 'authorized-test';
  const call = (path, body, headers) => forwardPlus(request('/plus/' + path, body, headers), env, {}, auth, isAdmin);
  assert.equal((await call('claim', {account: 'a', created: 1})).status, 401);
  assert.equal((await call('status', {}, {authorization: 'missing'})).status, 401);
  assert.equal((await call('issue', {months: null, maxUses: 1}, {authorization: 'one'})).status, 403);
  assert.equal((await handleRequest(request('/issue', {months: null, maxUses: 1}), store, adminToken, start)).status, 403);
  const {code} = await (await call('issue', {months: null, maxUses: 1}, {'x-admin-key': 'authorized-test'})).json();
  const claimed = await (await call('claim', {account: 'forged', created: 1}, {authorization: 'one'})).json();
  assert.equal(claimed.credits, 6);
  const redeemed = await call('redeem', {code}, {authorization: 'one'});
  assert.equal(redeemed.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await (await call('status', {}, {authorization: 'two'})).json(), {
    credits: 6, canClaimToday: false, plus: {active: true, lifetime: true, until: null},
    lastClaimAt: tomorrow, nextClaimAt: tomorrow + 86400000, serverTime: tomorrow,
    history: [{id: 1, amount: 1, reason: 'daily', time: tomorrow}],
  });
});

test('Analyse renvoie les données côté serveur et débite après un résultat exploitable', async t => {
  const store = ledger();
  const preview = {PLUS_ANALYSIS_PREVIEW: '1'};
  const params = {fuel: 'E10', stationId: '75000001', radius: 5, period: 30};
  let upstream = [];
  t.mock.method(globalThis, 'fetch', async url => {
    const target = new URL(url);
    assert.equal(target.hostname, 'public.opendatasoft.com');
    assert.equal(target.searchParams.get('group_by'), "date_format(update,'yyyy-MM-dd') AS date");
    assert.equal(target.searchParams.get('select'), 'avg(price_e10) AS price');
    return Response.json({results: upstream});
  });
  const call = (account, confirm, now = start, env = preview) =>
    handleRequest(request('/analysis', {account, params, confirm}), store, adminToken, now, env);
  assert.equal((await call('a', true, start, {})).status, 503);
  assert.equal((await call('a', false)).status, 409);
  assert.equal((await call('a', true)).status, 422);
  assert.equal(store.status('a', start).credits, 5);
  upstream = [{date: '2026-11-26', price: 1.8}];
  const result = await (await call('a', true)).json();
  assert.equal(result.credits, 4);
  assert.equal(result.result.prices.at(-1), 1.8);
  assert.deepEqual(result.analysis, {unlocked: true, expires: start + 86400000});
  assert.equal((await (await call('a', false)).json()).credits, 4);
  assert.equal((await call('a', false, start + 86400000)).status, 409);
  store.saveStripeSubscription('sub_Analysis', 'b', {plan: 'month', status: 'active',
    until: start + 86400000, periodEnd: start + 86400000, cancelAtPeriodEnd: false}, null, start);
  assert.equal((await (await call('b', false)).json()).credits, 5);
  for (let day = 1; day <= 4; day++) store.unlockAnalysis('a', start + day * 86400000);
  assert.equal((await call('a', true, start + 5 * 86400000)).status, 409);
});

test('les stations arrivent en JSON et toute redirection du fournisseur est refusée', async () => {
  const point = {lat: 48.8566, lon: 2.3522};
  const fixtures = [{id: 94160001, geom: point, e10_prix: 1.79}];
  const result = await nearby(point, 5, async (url, options) => {
    assert.equal(new URL(url).searchParams.get('where'), "within_distance(geom,geom'POINT(2.3522 48.8566)',5000m)");
    assert.equal(options.redirect, 'manual');
    return Response.json({results: fixtures});
  });
  assert.deepEqual(result, fixtures);
  await assert.rejects(nearby(point, 5, async () => Response.redirect('https://example.test/')),
    {code: 'advanced_service_unavailable', status: 503});
});

test('Radar ouvre pour 10 minutes après le premier résultat utilisable et persiste entre appareils', async t => {
  const db = new DatabaseSync(':memory:');
  let store = ledger(db);
  let now = start;
  let completeAt = start + 3000;
  let searches = [];
  let upstream = new Response(null, {status: 503});
  const params = {lat: 48.8566, lon: 2.3522, radius: 5, fuel: 'E10'};
  const station = {id: 94160001, geom: {lat: 48.9, lon: 2.35}, e10_prix: 1.65, gazole_prix: 1.75,
    horaires_automate_24_24: 'Oui'};
  t.mock.method(globalThis, 'fetch', async url => {
    searches.push(new URL(url).searchParams.get('where'));
    await new Promise(resolve => setImmediate(resolve));
    return upstream.clone();
  });
  const env = {
    USERS: {get: async key => key === 'user:a@example.test' && JSON.stringify({cree: start})},
    PLUS: {fetch: (url, init) => handleRequest(new Request(url, init), store, adminToken, now,
      {PLUS_RADAR_PREVIEW: '1'}, () => completeAt)},
  };
  const identity = req => ['device-1', 'device-2'].includes(req.headers.get('authorization')) ? 'a@example.test' : null;
  const call = (path, body, device = 'device-1') =>
    forwardPlus(request('/plus/' + path, body, {authorization: device}), env, {}, identity, () => false);
  const radar = (activate, values = params, device) => call('radar', {activate, params: values}, device);
  const status = async device => (await call('status', {}, device)).json();

  assert.equal((await radar(true, params, 'anonymous')).status, 401);
  assert.equal((await radar(true, {...params, radius: 275})).status, 400);
  assert.equal((await radar(false)).status, 409);
  assert.equal(searches.length, 0);
  assert.equal((await radar(true)).status, 503);
  assert.equal((await status()).credits, 5);
  upstream = Response.json({results: [{...station, e10_prix: null}]});
  assert.equal((await (await radar(true)).json()).radar.expires, null);
  assert.equal((await status()).credits, 5);

  upstream = Response.json({results: [station]});
  const replies = await Promise.all([radar(true), radar(true, params, 'device-2')]);
  for (const response of replies) {
    const result = await response.json();
    assert.equal(result.credits, 4);
    assert.equal(result.results[0].e10_prix, 1.65);
    assert.equal(result.radar.expires, completeAt + 600000);
  }
  store = ledger(db);
  const restored = await status('device-2');
  assert.equal(restored.radar.expires, completeAt + 600000);
  assert.deepEqual(restored.history.map(({amount, reason, time}) => ({amount, reason, time})),
    [{amount: -1, reason: 'radar', time: completeAt}]);

  const changed = await (await radar(false, {lat: 45.75, lon: 4.85, radius: 20, fuel: 'Gazole'})).json();
  assert.equal(changed.results[0].gazole_prix, 1.75);
  assert.equal(changed.credits, 4);
  assert.equal(searches.at(-1), "within_distance(geom,geom'POINT(4.85 45.75)',20000m)");

  now = restored.radar.expires - 1;
  completeAt = restored.radar.expires;
  assert.equal((await radar(false)).status, 409);
  now++;
  const count = searches.length;
  assert.equal((await radar(false)).status, 409);
  assert.equal((await status()).radar.expires, null);
  assert.equal(searches.length, count);
  assert.equal((await status()).credits, 4);
  assert.equal((await (await radar(true)).json()).credits, 3);
  for (let i = 0; i < 3; i++) {
    now += 600000;
    completeAt = now;
    assert.equal((await radar(true)).status, 200);
  }
  assert.equal((await status()).credits, 0);
  assert.equal((await radar(false)).status, 200);
  now += 600000;
  completeAt = now;
  assert.deepEqual(await (await radar(true)).json(), {error: 'credits_insufficient'});
});

test('Radar est illimité pour Plus avec un solde nul', async t => {
  const store = ledger();
  for (let i = 5; i >= 1; i--) store.unlockAnalysis('plus', start - i * 86400000);
  store.saveStripeSubscription('sub_Radar', 'plus', {plan: 'month', status: 'active',
    until: start + 900000, periodEnd: start + 900000, cancelAtPeriodEnd: true}, null, start);
  t.mock.method(globalThis, 'fetch', async () => Response.json({results: [
    {id: 94160003, geom: {lat: 48.85, lon: 2.35}, e85_prix: 1.1, horaires_automate_24_24: 'Oui'},
  ]}));
  const query = request('/radar', {account: 'plus', activate: false,
    params: {lat: 48.86, lon: 2.35, radius: 5, fuel: 'E85'}});
  const result = await (await handleRequest(query, store, adminToken, start, {PLUS_RADAR_PREVIEW: '1'})).json();
  assert.equal(result.credits, 0);
  assert.equal(result.plus.active, true);
  assert.equal(result.radar.expires, null);
  assert.equal(result.results.length, 1);
  assert.equal(store.history('plus').filter(entry => entry.reason === 'radar').length, 0);
});

test('une recharge confirmée vaut un crédit et un identifiant ne compte qu’une fois', async () => {
  const store = ledger();
  const grant = (account, event, headers) =>
    handleRequest(request('/reward', {account, event}, headers), store, adminToken, start);
  assert.equal((await grant('a', 'test-1')).status, 403);
  const headers = {authorization: 'Bearer ' + adminToken};
  const parallel = await Promise.all([grant('a', 'test-1', headers), grant('a', 'test-1', headers)]);
  const sameAccount = await Promise.all(parallel.map(response => response.json()));
  const wrongAccount = await (await grant('b', 'test-1', headers)).json();
  assert.deepEqual([...sameAccount.map(result => result.credits), wrongAccount.credits], [6, 6, 5]);
  assert.equal(sameAccount.filter(result => result.rewarded).length, 1);
  assert.equal(wrongAccount.rewarded, false);
  assert.deepEqual(store.history('a').map(entry => ({...entry})), [{id: 1, amount: 1, reason: 'reward', time: start}]);
  assert.deepEqual(store.history('b'), []);
});

test('le quota de simulation compte uniquement les récompenses confirmées sur cinq heures', async () => {
  const store = ledger();
  const env = {PLUS_REWARD_SIMULATION: '1', PLUS_BILLING_TEST: '1'};
  const post = (action, now, account = 'a', body = {}, flags = env) =>
    handleRequest(request('/simulation/' + action, {account, ...body}), store, adminToken, now, flags, () => now, true);
  assert.equal((await post('start', start, 'a', {}, {})).status, 404);
  assert.equal((await post('start', start, 'a', {}, {...env, STRIPE_SECRET_KEY: 'sk_live_fixture'})).status, 404);
  assert.equal((await post('start', start, 'a', {}, {...env, STRIPE_SECRET_KEY: 'rk_live_fixture'})).status, 404);
  assert.equal((await handleRequest(request('/simulation/start', {account: 'a'}), store, adminToken, start, env)).status, 404);
  const production = await handleRequest(request('/status', {account: 'a'}), store, adminToken, start, env);
  assert.equal((await production.json()).rewards, undefined);
  const abandoned = await (await post('start', start)).json();
  const first = start + 3000;
  for (let i = 0; i < 10; i++) {
    const now = start + 1500 + i * 2000;
    const {id} = await (await post('start', now)).json();
    if (i === 0) {
      assert.equal((await post('finish', now + 1499, 'a', {id})).status, 409);
      assert.equal((await post('finish', now + 1500, 'b', {id})).status, 409);
      assert.equal((await post('finish', now + 1500, 'a', {id: abandoned.id})).status, 409);
    }
    const [a,b] = await Promise.all([post('finish', now + 1500, 'a', {id}), post('finish', now + 1500, 'a', {id})]
      .map(async response => (await response).json()));
    assert.equal(Number(a.rewarded) + Number(b.rewarded), 1);
    assert.equal(a.credits, 6 + i);
    assert.equal(a.rewards.remaining, 9 - i);
  }
  const windowMs = 18000000;
  assert.deepEqual(store.previewRewards('a', first + windowMs - 1),
    {mode: 'simulation', limit: 10, remaining: 0, nextAt: first + windowMs});
  assert.equal((await post('start', first + windowMs - 1)).status, 409);
  assert.equal((await post('start', first + windowMs)).status, 200);
  assert.equal((await post('start', first + 20000, 'b')).status, 200);
  assert.equal((await post('start', first + 20000, 'a', {}, {...env, PLUS_REWARD_LIMIT: '12'})).status, 409);
});

test('les récompenses vérifiées et simulées partagent un quota atomique', async () => {
  const store = ledger();
  const ad = store.startPreviewAd('a', start);
  for (let i = 0; i < 9; i++) store.reward('a', 'event:' + i, start);
  assert.equal(store.finishPreviewAd('a', ad.id, start + 1500), true);
  assert.equal(store.reward('a', 'event:0', start + 1500).rewarded, false);
  assert.throws(() => store.reward('a', 'event:10', start + 1500), {code: 'reward_limit'});
  assert.equal(store.status('a', start + 1500).credits, 15);
  assert.equal(store.reward('a', 'event:10', start + 18000000).rewarded, true);
});

test('le plafond survit au redémarrage et un débit relit le solde', async () => {
  const db = new DatabaseSync(':memory:');
  const store = ledger(db);
  const state = store.status('a', start);
  store.debit('a', 5, 'test', start);
  assert.equal(state.credits, 5);
  assert.throws(() => store.debit('a', 1, 'test', start), {code: 'credits_insufficient'});
  assert.throws(() => db.exec("UPDATE member SET credits = -1 WHERE account = 'a'"), /negative credits/);
  const call = (instance, path) => handleRequest(request(path, {account: 'a', code: 'invalid'}), instance, adminToken, start);
  for (let i = 0; i < 12; i++) assert.equal((await call(store, '/preview')).status, 404);
  assert.equal((await call(ledger(db), '/redeem')).status, 429);
});

test('la suppression Plus est privée et conserve la protection contre les confirmations rejouées', async () => {
  const store = ledger();
  store.reward('a', 'confirmed', start);
  store.reward('b', 'separate', start);
  const erase = headers => handleRequest(request('/erase', {account: 'a'}, headers), store, adminToken, start);
  assert.equal((await erase({})).status, 403);
  assert.equal((await erase({authorization: 'Bearer ' + adminToken})).status, 200);
  assert.deepEqual(store.history('a'), []);
  assert.equal(store.status('b', start).credits, 6);
  assert.equal(store.reward('b', 'confirmed', start).rewarded, false);
});

test('la suppression protège un paiement en cours et vérifie directement les abonnements Stripe de test', async t => {
  const store = ledger();
  const account = 'a'.repeat(64);
  const env = {PLUS_BILLING_TEST: '1', STRIPE_SECRET_KEY: 'sk_test_fixture', STRIPE_WEBHOOK_SECRET: 'whsec_fixture',
    STRIPE_MONTHLY_PRICE: 'price_Month', STRIPE_YEARLY_PRICE: 'price_Year', STRIPE_RETURN_URL: 'https://test.example/france/'};
  store.reward(account, 'confirm-delete-test', start);
  store.checkoutAttempt(account, 'month', start);
  store.saveCustomer(account, 'cus_DeleteTest');
  let status = 'active';
  t.mock.method(globalThis, 'fetch', async url => {
    assert.equal(new URL(url).hostname, 'api.stripe.com');
    return Response.json({data: status ? [{status}] : [], has_more: false});
  });
  await assert.rejects(eraseBillingAccount(store, env, account, start), {code: 'stripe_checkout_open'});
  const later = start + 3600000;
  await assert.rejects(eraseBillingAccount(store, env, account, later), {code: 'stripe_subscription_pending'});
  assert.equal(store.status(account, later).credits, 6);
  status = null;
  await eraseBillingAccount(store, env, account, later);
  assert.equal(store.customer(account), undefined);
  assert.deepEqual(store.history(account), []);
});

test('le serveur vérifie les détours, garde le résultat et refuse de débiter en cas d’échec', async t => {
  const store = ledger();
  const id = crypto.randomUUID();
  const params = {origin: {lat: 48.8, lon: 2.3}, destination: {lat: 48.9, lon: 2.4},
    fuel: 'E10', liters: 42, consumption: 6};
  let upstream = [];
  let routable = true;
  const roads = [];
  t.mock.method(globalThis, 'fetch', async url => {
    const target = new URL(url);
    if (target.hostname === 'data.economie.gouv.fr') return Response.json({results: upstream});
    roads.push(target);
    if (!routable) return Response.json({}, {status: 503});
    const best = {distance: 5000, duration: 600, geometry: {coordinates: [[2.3, 48.8], [2.4, 48.9]]}};
    return Response.json(target.hostname === 'data.geopf.fr' ? best : {routes: [best]});
  });
  const call = (account, operation, env = {PLUS_TRIP_PREVIEW: '1'}, values = {}) =>
    handleRequest(request('/trip', {account, id: operation, confirm: true, params, ...values}), store, adminToken, start, env);
  assert.equal((await call('a', id, {})).status, 503);
  assert.equal((await call('a', 'unknown')).status, 400);
  routable = false;
  assert.equal((await call('a', id)).status, 503);
  assert.equal(store.status('a', start).credits, 5);
  routable = true;
  assert.equal((await call('a', id)).status, 422);
  assert.equal(store.status('a', start).credits, 5);
  upstream = [
    {id: '1', adresse: 'A', geom: {lat: 48.81, lon: 2.31}, e10_prix: 1.7},
    {id: '2', adresse: 'B', geom: {lat: 48.85, lon: 2.35}, e10_prix: 1.8},
  ];
  assert.equal((await call('a', id, undefined, {confirm: false})).status, 409);
  const completed = await (await call('a', id)).json();
  assert.equal(completed.credits, 4);
  assert.equal(completed.result.verified, 2);
  assert.equal(completed.result.choices[0].station.id, '1');
  assert.equal(completed.result.choices.at(-1).station.id, '2');
  assert.equal(roads[0].origin, 'https://data.geopf.fr');
  assert.equal(roads[0].searchParams.get('start'), '2.3,48.8');
  assert.equal(roads[0].searchParams.get('end'), '2.4,48.9');
  assert.equal(roads[0].searchParams.get('timeUnit'), 'second');
  assert.ok(roads.some(url => url.searchParams.get('intermediates') === '2.31,48.81'));
  assert.deepEqual(await (await call('a', id, undefined, {confirm: false})).json(), completed);
  const cached = await handleRequest(request('/trip/available', {account: 'a', params}), store, adminToken, start, {PLUS_TRIP_PREVIEW: '1'});
  assert.deepEqual(await cached.json(), completed);
  assert.deepEqual(await (await call('a', crypto.randomUUID(), undefined, {confirm: false})).json(), completed);
  assert.equal(store.history('a').filter(entry => entry.reason === 'trip').length, 1);
  assert.equal((await call('a', id, undefined, {params: {...params, liters: 43}})).status, 409);
  store.saveStripeSubscription('sub_Trip', 'b', {plan: 'year', status: 'active',
    until: start + 86400000, periodEnd: start + 86400000, cancelAtPeriodEnd: false}, null, start);
  const configured = {PLUS_TRIP_PREVIEW: '1', PLUS_OSRM_URL: 'https://routes.example/route/v1/driving/'};
  assert.equal((await call('b', id, configured, {confirm: false})).status, 200);
  assert.ok(roads.some(url => url.hostname === 'routes.example' && url.pathname.includes('2.31,48.81')));
  assert.equal(store.status('b', start).credits, 5);
});

test('une alerte est activée une fois, peut être modifiée, mise en pause et supprimée sans nouveau débit', async () => {
  const store = ledger();
  const id = crypto.randomUUID();
  const endpoint = (action, account, now, body = {}, env = alertPreview) =>
    handleRequest(request('/alerts/' + action, {account, id, ...body}), store, adminToken, now, env);
  assert.equal((await endpoint('add', 'a', start, {settings: fixtureAlert}, {})).status, 503);
  const invalid = {...fixtureAlert, sub: {...fixtureAlert.sub, endpoint: 'https://unrelated.example.test/'}};
  assert.equal((await endpoint('add', 'a', start, {settings: invalid})).status, 400);
  assert.equal(store.status('a', start).credits, 5);
  assert.equal((await endpoint('add', 'a', start, {settings: fixtureAlert})).status, 409);
  assert.equal(store.status('a', start).credits, 5);
  const create = async () => (await endpoint('add', 'a', start, {settings: fixtureAlert, confirm: true})).json();
  const results = await Promise.all([create(), create()]);
  assert.equal(results[0].alerts.length, 1);
  assert.equal(results[1].credits, 4);
  assert.equal(results[0].alerts[0].sub, undefined);
  assert.equal(results[0].alerts[0].active, true);
  assert.equal(results[0].alerts[0].until, null);
  assert.equal(store.history('a').filter(entry => entry.reason === 'alert').length, 1);
  assert.equal((await endpoint('add', 'a', start, {id: crypto.randomUUID(), settings: fixtureAlert})).status, 409);
  assert.equal((await endpoint('toggle', 'b', start, {active: true})).status, 404);
  assert.equal((await endpoint('edit', 'b', start, {settings: fixtureAlert})).status, 404);
  const {sub, ...withoutSubscription} = fixtureAlert;
  const after = start + 8 * 86400000;
  assert.equal(store.alerts('a', after)[0].active, true);
  const paused = await (await endpoint('toggle', 'a', after, {active: false})).json();
  assert.equal(paused.alerts[0].active, false);
  assert.equal(paused.alerts[0].paused, true);
  assert.equal(paused.credits, 4);
  const edited = await (await endpoint('edit', 'a', after, {settings: {...withoutSubscription, rayon: 50, seuil: 6}})).json();
  assert.equal(edited.alerts[0].rayon, 50);
  assert.equal(edited.alerts[0].seuil, 6);
  assert.equal(edited.alerts[0].active, false);
  const reactivated = await (await endpoint('toggle', 'a', after, {active: true})).json();
  assert.equal(reactivated.alerts[0].active, true);
  assert.equal(reactivated.credits, 4);
  assert.equal((await endpoint('remove', 'b', after)).status, 200);
  assert.equal((await (await endpoint('remove', 'a', after)).json()).alerts.length, 0);
  assert.equal((await endpoint('add', 'a', after, {settings: fixtureAlert})).status, 404);
  const code = await store.issue({months: 6, maxUses: 1}, start);
  const access = await store.redeem('b', code.code, start);
  const plusAlert = await (await endpoint('add', 'b', start, {settings: fixtureAlert})).json();
  assert.equal(plusAlert.credits, 5);
  assert.equal(plusAlert.alerts[0].until, null);
  assert.equal(store.alerts('b', access.plus.until)[0].active, true);
  const preview = {PLUS_ALERTS_PREVIEW: '1'};
  const simulated = await (await endpoint('add', 'preview', start,
    {settings: withoutSubscription, confirm: true}, preview)).json();
  assert.equal(simulated.alerts[0].active, true);
  assert.equal(simulated.credits, 4);
  assert.equal(simulated.alertsPreview, true);
  assert.equal(store.scheduledAlerts('', start).alerts.some(alert => alert.account === 'preview'), false);
  for (let index = 0; index < 4; index++) {
    assert.equal((await endpoint('add', 'preview', start,
      {id: crypto.randomUUID(), settings: {...withoutSubscription, rayon: 50, seuil: index + 1}, confirm: true}, preview)).status, 200);
  }
  assert.equal((await endpoint('add', 'preview', start,
    {id: crypto.randomUUID(), settings: {...withoutSubscription, rayon: 20}, confirm: true}, preview)).status, 409);
  assert.equal(store.status('preview', start).credits, 0);
  assert.equal(store.alerts('preview', start, null, true).length, 5);
});

test('la migration conserve les alertes existantes et leur seuil historique', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE extra_alert (account TEXT NOT NULL, id TEXT NOT NULL,
    data TEXT NOT NULL, until INTEGER, removed INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (account, id));`);
  const id = crypto.randomUUID();
  const ends = start + 1000;
  db.prepare('INSERT INTO extra_alert VALUES (?, ?, ?, ?, 0)')
    .run('legacy', id, JSON.stringify({...fixtureAlert, seuil: 8}), ends);
  const store = ledger(db);
  assert.equal(store.alerts('legacy', start)[0].active, true);
  assert.equal(store.alerts('legacy', ends)[0].active, false);
  store.editAlert('legacy', id, {...fixtureAlert, rayon: 50, seuil: 8});
  store.setAlertActive('legacy', id, true);
  assert.equal(store.alerts('legacy', ends)[0].active, true);
  assert.equal(store.alerts('legacy', ends)[0].seuil, 8);
  assert.equal(store.status('legacy', ends).credits, 5);
});

test('les alertes espagnoles demandent une autorisation et sont livrées indépendamment', async () => {
  const store = ledger();
  const id = crypto.randomUUID();
  const spain = {PLUS_ALERTS_ES_LIVE: '1'};
  const {sub, ...settings} = {...fixtureAlert, country: 'espagne', name: 'Madrid',
    lat: 40.41, lon: -3.70, carburant: 'GasoleoA'};
  const call = (path, body, env = spain) =>
    handleRequest(request(path, {account: 'a', id, ...body}), store, adminToken, start, env);
  const old = await call('/alerts/add', {settings, confirm: true}, {PLUS_ALERTS_PREVIEW: '1'});
  assert.equal(old.status, 200);
  const status = await (await call('/status', {})).json();
  assert.deepEqual(status.liveAlertCountries, ['espagne']);
  assert.equal(status.alerts[0].needsNotifications, true);
  assert.equal(status.alerts[0].active, false);
  assert.equal((await call('/alerts/add', {id: crypto.randomUUID(), settings: {...settings, rayon: 10}, confirm: true})).status, 400);
  assert.equal((await call('/alerts/add', {id: crypto.randomUUID(), settings: fixtureAlert, confirm: true})).status, 503);
  assert.equal((await call('/alerts/renew', {})).status, 400);
  const renewed = await (await call('/alerts/renew', {sub})).json();
  assert.equal(renewed.alerts[0].active, true);
  assert.equal(renewed.credits, 4);
  store.addAlert('b', crypto.randomUUID(), fixtureAlert, start, null, true);
  const env = {...spain, PLUS_ADMIN_TOKEN: adminToken,
    PLUS: {fetch: (url, init) => handleRequest(new Request(url, init), store, adminToken, start, spain)}};
  const rows = [
    {id: '1001', adresse: 'Madrid A', geom: {lat: 40.41, lon: -3.70}, gasoleoA_prix: 1.50},
    {id: '1002', adresse: 'Madrid B', geom: {lat: 40.42, lon: -3.71}, gasoleoA_prix: 1.70},
  ];
  const sends = [];
  const send = async (...args) => {sends.push(args);return {ok: true};};
  const nearby = async alert => {assert.equal(alert.country, 'espagne');return rows;};
  await deliverExtraAlerts(env, send, nearby);
  await deliverExtraAlerts(env, send, nearby);
  assert.equal(sends.length, 1);
  assert.equal(sends[0][2], 'Diésel · 1,500 €/L · Madrid A');
  assert.equal(sends[0][4].country, 'espagne');
});

test('le traitement planifié envoie une fois par jour et transmet la station cible', async () => {
  const store = ledger();
  const id = crypto.randomUUID();
  store.addAlert('a', id, fixtureAlert, start, null, true);
  let now = start;
  const env = {...alertPreview, PLUS_ADMIN_TOKEN: adminToken,
    PLUS: {fetch: (url, init) => handleRequest(new Request(url, init), store, adminToken, now, alertPreview)}};
  const sent = [];
  let expired = false;
  const send = async (...args) => {sent.push(args); return {expire: expired};};
  let rows = [{id: '75000', adresse: 'Station A', geom: {lat: 48.8, lon: 2.3}, e10_prix: 1.8}];
  const load = async () => rows;
  await deliverExtraAlerts(env, send, load);
  assert.equal(sent.length, 0);
  rows.push({id: '75001', adresse: 'Station B', geom: {lat: 48.81, lon: 2.31}, e10_prix: 2});
  await Promise.all([deliverExtraAlerts(env, send, load), deliverExtraAlerts(env, send, load)]);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0][4], {stationId: '75000', lat: 48.8, lon: 2.3, carburant: 'E10', country: 'france'});
  now = tomorrow;
  expired = true;
  await deliverExtraAlerts(env, send, load);
  assert.equal(sent.length, 2);
  assert.equal(store.alerts('a', now)[0].needsNotifications, true);
  assert.equal(store.alerts('a', now)[0].active, false);
  assert.equal(store.scheduledAlerts('', now).alerts.length, 0);
  store.setAlertActive('a', id, true, fixtureAlert.sub);
  assert.equal(store.alerts('a', now)[0].active, true);
  assert.equal(store.status('a', now).credits, 4);
  assert.equal((await handleRequest(request('/scheduled/alerts', {}), store, adminToken, now, alertPreview)).status, 403);
});

async function checkStripeBilling(t, liveMode) {
  const store = ledger();
  const account = 'a'.repeat(64);
  const annualAccount = 'b'.repeat(64);
  const settings = {PLUS_BILLING_TEST: '1', STRIPE_SECRET_KEY: 'sk_test_fixture', STRIPE_WEBHOOK_SECRET: 'whsec_fixture',
    STRIPE_MONTHLY_PRICE: 'price_Month', STRIPE_YEARLY_PRICE: 'price_Year',
    STRIPE_RETURN_URL: 'https://preprod.example.test/france/'};
  if (liveMode) {
    delete settings.PLUS_BILLING_TEST;
    settings.PLUS_BILLING_LIVE = '1';
    settings.STRIPE_SECRET_KEY = 'rk_live_fixture';
  }
  const calls = [];
  const amounts = liveMode ? {month: 99, year: 999} : {month: 100, year: 1000};
  let stripeMonth = amounts.month;
  let existing = [];
  let subscription = {id: 'sub_Test', livemode: liveMode, customer: 'cus_Test', status: 'active',
    metadata: {carburantradar_account: account}, latest_invoice: {status: 'paid'},
    items: {data: [{price: {id: 'price_Month'}, current_period_end: Math.floor(start / 1000) + 3600}]}};
  t.mock.method(globalThis, 'fetch', async (uri, options) => {
    const path = new URL(uri).pathname;
    calls.push({path, ...options});
    if (path === '/v1/prices/price_Month') return Response.json({livemode: liveMode, active: true, currency: 'eur',
      unit_amount: stripeMonth, recurring: {interval: 'month', interval_count: 1}});
    if (path === '/v1/prices/price_Year') return Response.json({livemode: liveMode, active: true, currency: 'eur',
      unit_amount: amounts.year, recurring: {interval: 'year', interval_count: 1}});
    if (path === '/v1/customers') return Response.json({
      id: options.body.get('metadata[carburantradar_account]') === account ? 'cus_Test' : 'cus_Second',
    });
    if (path === '/v1/subscriptions') return Response.json({data: existing, has_more: false});
    if (path === '/v1/checkout/sessions') return Response.json({url: 'https://checkout.stripe.com/test'});
    if (path === '/v1/billing_portal/sessions') return Response.json({url: 'https://billing.stripe.com/test'});
    if (path === '/v1/subscriptions/' + subscription.id) return Response.json(subscription);
    throw new Error('Stripe route inattendue : ' + path);
  });
  const call = (path, payload = {}, env = settings) =>
    handleRequest(request(path, {account, ...payload}), store, adminToken, start, env);
  if (liveMode) {
    assert.equal((await (await call('/status')).json()).billing.canCheckout, false);
    assert.equal((await call('/checkout', {plan: 'month'})).status, 503);
    assert.equal(calls.length, 0);
    assert.deepEqual(await verifyBillingPrices(settings), {mode: 'live', currency: 'eur', amounts, checkoutEnabled: false});
    assert.deepEqual(calls.map(call => call.path), ['/v1/prices/price_Month', '/v1/prices/price_Year']);
    settings.PLUS_CHECKOUT_LIVE = '1';
    assert.equal((await (await call('/status')).json()).billing.canCheckout, true);
  }
  assert.equal((await call('/checkout', {plan: 'month'}, {...settings, PLUS_BILLING_TEST: '0', PLUS_BILLING_LIVE: '0'})).status, 503);
  assert.equal((await call('/checkout', {plan: 'month'}, {...settings, STRIPE_SECRET_KEY: liveMode ? 'sk_test_fixture' : 'sk_live_fixture'})).status, 503);
  stripeMonth++;
  assert.equal((await call('/checkout', {plan: 'month'})).status, 503);
  assert.equal(calls.some(item => item.path === '/v1/checkout/sessions'), false);
  stripeMonth--;
  assert.equal((await call('/checkout', {plan: 'month'})).status, 200);
  assert.equal((await call('/checkout', {plan: 'month'})).status, 200);
  assert.equal((await call('/checkout', {plan: 'year'})).status, 409);
  const attempts = calls.filter(item => item.path === '/v1/checkout/sessions');
  assert.equal(attempts[0].headers['Idempotency-Key'], attempts[1].headers['Idempotency-Key']);
  assert.equal(attempts[0].body.get('line_items[0][price]'), 'price_Month');
  assert.equal(attempts[0].body.get('success_url'), settings.STRIPE_RETURN_URL + '?plus=retour');
  assert.equal(store.status(account, start).plus.active, false);
  existing = [{id: 'sub_Test', metadata: {carburantradar_account: account}, status: 'active'}];
  assert.equal((await call('/checkout', {plan: 'month'})).status, 409);
  assert.equal(store.status(account, start).plus.active, true);
  const {billing} = await (await call('/status')).json();
  assert.equal(billing.test, !liveMode);
  assert.deepEqual(billing.amounts, amounts);
  assert.equal(billing.subscription.plan, 'month');
  existing = [];
  let eventSequence = 0;
  const event = (type, object, {live = liveMode, skew = 0, tampered = false, id = 'evt_' + ++eventSequence} = {}) => {
    const raw = JSON.stringify({id, api_version: '2026-11-18.endive', livemode: live, type, data: {object}}, null, 2);
    const timestamp = Math.floor(start / 1000) + skew;
    const hmac = createHmac('sha256', settings.STRIPE_WEBHOOK_SECRET).update(timestamp + '.' + raw).digest('hex');
    return new Request('https://example.test/plus/stripe/webhook', {method: 'POST',
      headers: {'Stripe-Signature': 't=' + timestamp + ',v1=' + hmac}, body: tampered ? raw + ' ' : raw});
  };
  const bindings = {PLUS: {fetch: (url, init) => handleRequest(new Request(url, init), store, adminToken, start, settings)}};
  const productionProxy = {...bindings, SECURE_ACCOUNTS: {}, MIGRATION_REGISTRY: {}, PLUS_BILLING_LIVE: '1'};
  const webhook = (type, object, options) => {
    const signed = event(type, object, options);
    return liveMode ? migrationProxyFetch(signed, productionProxy) : forwardPlus(signed, bindings, {});
  };
  if (liveMode) {
    const signed = event('customer.subscription.created', subscription);
    const fixtureProxy = {...productionProxy, REHEARSAL_FIXTURE_ONLY: '1'};
    assert.equal((await migrationProxyFetch(signed, fixtureProxy)).status, 404);
    const oversized = new Request(signed.url, {method: 'POST', headers: signed.headers, body: 'x'.repeat(1024 * 1024 + 1)});
    assert.equal((await migrationProxyFetch(oversized, productionProxy)).status, 413);
    const closedCheckout = {...settings, PLUS_CHECKOUT_LIVE: '0'};
    const ingress = {PLUS: {fetch: (input, init) =>
      handleRequest(new Request(input, init), store, adminToken, start, closedCheckout)}};
    assert.equal((await stripeIngress.fetch(new Request('https://webhook.example.test/plus/checkout', {method: 'POST'}), ingress)).status, 404);
    assert.equal((await stripeIngress.fetch(new Request(signed.url), ingress)).status, 405);
    assert.equal((await stripeIngress.fetch(new Request('https://webhook.example.test/internal/billing-prices'), ingress)).status, 404);
    assert.equal((await stripeIngress.fetch(event('customer.subscription.created', subscription), ingress)).status, 200);

  }
  const invoice = id => ({object: 'invoice', parent: {
    type: 'subscription_details', subscription_details: {subscription: id},
  }});
  for (const options of [{live: !liveMode}, {skew: 301}, {tampered: true}]) {
    assert.equal((await webhook('customer.subscription.created', subscription, options)).status, 400);
  }
  subscription.latest_invoice.status = 'open';
  await webhook('customer.subscription.created', subscription);
  assert.equal(store.status(account, start).plus.active, true);
  subscription.latest_invoice.status = 'paid';
  const duplicate = () => webhook('checkout.session.completed', {mode: 'subscription', subscription: 'sub_Test'}, {id: 'evt_checkout'});
  const before = calls.length;
  assert.deepEqual((await Promise.all([duplicate(), duplicate()])).map(response => response.status), [200, 200]);
  assert.equal(calls.length - before, 1);
  assert.equal(store.status(account, start).plus.active, true);
  const paidUntil = store.status(account, start).plus.until;
  assert.equal((await call('/portal')).status, 200);
  assert.equal(calls.at(-1).body.get('return_url'), settings.STRIPE_RETURN_URL + '?plus=gestion');
  assert.equal((await call('/portal', {account: annualAccount, customer: 'cus_Test'})).status, 404);
  subscription.cancel_at_period_end = true;
  await webhook('customer.subscription.updated', subscription);
  assert.equal(store.status(account, start).plus.until, paidUntil);
  const paidItems = subscription.items;
  subscription = {...subscription, cancel_at_period_end: false,
    latest_invoice: {status: 'draft', billing_reason: 'subscription_cycle', auto_advance: true},
    items: {data: [{price: {id: 'price_Month'}, current_period_end: paidUntil / 1000 + 2592000}]}};
  assert.equal((await webhook('customer.subscription.updated', subscription)).status, 200);
  assert.equal(store.status(account, paidUntil - 1).plus.active, true);
  assert.equal(store.status(account, paidUntil).plus.active, true);
  assert.equal(store.status(account, paidUntil + 2 * 3600000).plus.active, false);
  subscription.latest_invoice.status = 'open';
  subscription.status = 'past_due';
  assert.equal((await webhook('invoice.payment_failed', invoice('sub_Test'))).status, 200);
  assert.equal(store.status(account, paidUntil).plus.active, false);
  subscription.status = 'active';
  subscription.latest_invoice.status = 'paid';
  assert.equal((await webhook('invoice.paid', invoice('sub_Test'))).status, 200);
  assert.equal(store.status(account, paidUntil).plus.active, true);
  subscription.items = paidItems;
  subscription.cancel_at_period_end = true;
  assert.equal((await webhook('customer.subscription.updated', subscription)).status, 200);
  subscription = {...subscription, status: 'past_due', items: {data: [{
    price: {id: 'price_Month'}, current_period_end: Math.floor(start / 1000) + 7200,
  }]}};
  assert.equal((await webhook('invoice.payment_failed', invoice('sub_Test'))).status, 200);
  assert.equal(store.status(account, start).plus.until, paidUntil);
  assert.equal(store.status(account, paidUntil).plus.active, false);
  subscription.status = 'active';
  assert.equal((await webhook('invoice.paid', invoice('sub_Test'))).status, 200);
  assert.ok(store.status(account, start).plus.until > paidUntil);
  subscription.status = 'canceled';
  const canceled = await webhook('customer.subscription.deleted', subscription);
  assert.equal(canceled.status, 200);
  assert.deepEqual(await canceled.json(), {received: true});
  await webhook('customer.subscription.created', {id: 'sub_Test'});
  assert.equal(store.status(account, start).plus.active, false);
  assert.equal((await call('/checkout', {account: annualAccount, plan: 'year'})).status, 200);
  assert.equal(calls.at(-1).body.get('line_items[0][price]'), 'price_Year');
  assert.equal(store.status(annualAccount, start).plus.active, false);
  const annualExpiry = Math.floor(start / 1000) + 365 * 86400;
  subscription = {id: 'sub_Annual', livemode: liveMode, customer: 'cus_Second', status: 'active',
    metadata: {carburantradar_account: annualAccount}, latest_invoice: {status: 'paid'},
    items: {data: [{price: {id: 'price_Year'}, current_period_end: annualExpiry}]}};
  assert.equal((await webhook('invoice.paid', invoice('sub_Annual'))).status, 200);
  assert.deepEqual(store.status(annualAccount, start).plus, {active: true, lifetime: false, until: annualExpiry * 1000});
  assert.equal(store.status(annualAccount, start).credits, 5);
  assert.equal(store.status(account, start).plus.active, false);
  const nonPlus = {id: 'si_Base', price: {id: 'price_Base'}};
  // Une liste tronquée ne prouve pas le retrait du tarif.
  subscription.items = {data: [nonPlus]};
  assert.equal((await webhook('customer.subscription.updated', subscription, {id: 'evt_priceChange'})).status, 503);
  assert.equal(store.hasStripeEvent('evt_priceChange'), false);
  assert.equal(store.status(annualAccount, start).plus.until, annualExpiry * 1000);
  subscription.metadata = {};
  subscription.items = {data: [nonPlus], has_more: false};
  assert.equal((await webhook('customer.subscription.updated', subscription, {id: 'evt_priceChange'})).status, 200);
  assert.equal(store.status(annualAccount, start).plus.active, false);
  assert.equal(store.hasOpenSubscription(annualAccount), true);
  subscription.items = {data: [{price: {id: 'price_Year'}, current_period_end: annualExpiry}]};
  assert.equal((await webhook('invoice.paid', invoice('sub_Annual'))).status, 200);
  assert.equal(store.status(annualAccount, start).plus.active, true);
  subscription.items = {data: [], has_more: false};
  subscription.status = 'canceled';
  assert.equal((await webhook('customer.subscription.deleted', subscription)).status, 200);
  assert.equal((await webhook('invoice.paid', invoice('sub_Annual'))).status, 200);
  assert.equal(store.status(annualAccount, start).plus.active, false);
  assert.equal(store.hasOpenSubscription(annualAccount), false);
  assert.equal(store.status(annualAccount, start).credits, 5);
  assert.equal(store.billingDetails(annualAccount).plan, 'year');
  assert.equal(store.billingDetails(annualAccount).periodEnd, annualExpiry * 1000);
  const {code} = await store.issue({months: 6, maxUses: 1}, start);
  const gift = (await store.redeem(annualAccount, code, start)).plus;
  assert.equal((await webhook('invoice.paid', invoice('sub_Annual'))).status, 200);
  assert.deepEqual(store.status(annualAccount, start).plus, gift);
  assert.ok(calls.every(({headers}) => headers['Stripe-Version'] === '2025-04-30.basil'));
}

test('Stripe de test vérifie le cycle des abonnements', t => checkStripeBilling(t, false));
test('Stripe de production vérifie le cycle des abonnements avec une API simulée', t => checkStripeBilling(t, true));

test('Checkout retrouve un abonnement et son tarif Plus sur une page suivante', async t => {
  const store = ledger();
  const account = 'd'.repeat(64);
  const end = Math.floor(start / 1000) + 3600;
  const env = {PLUS_BILLING_TEST: '1', STRIPE_SECRET_KEY: 'sk_test_fixture', STRIPE_WEBHOOK_SECRET: 'whsec_fixture',
    STRIPE_MONTHLY_PRICE: 'price_Month', STRIPE_YEARLY_PRICE: 'price_Year', STRIPE_RETURN_URL: 'https://test.example/france/'};
  store.saveCustomer(account, 'cus_Pages');
  const closed = {id: 'sub_Old', status: 'canceled', metadata: {carburantradar_account: account}};
  const open = {id: 'sub_Open', livemode: false, customer: 'cus_Pages', status: 'active', metadata: closed.metadata,
    latest_invoice: {status: 'paid'}, items: {data: [{id: 'si_Base', price: {id: 'price_Base'}}], has_more: true}};
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const {pathname, searchParams} = new URL(url);
    calls.push([init.method, pathname, searchParams.get('starting_after')]);
    if (pathname === '/v1/prices/price_Month') return Response.json({livemode: false, active: true, currency: 'eur',
      unit_amount: 100, recurring: {interval: 'month', interval_count: 1}});
    if (pathname === '/v1/subscriptions') {
      assert.equal(searchParams.get('customer'), 'cus_Pages');
      return Response.json(searchParams.has('starting_after') ? {data: [open], has_more: false} : {data: [closed], has_more: true});
    }
    if (pathname === '/v1/subscriptions/sub_Open') return Response.json(open);
    if (pathname === '/v1/subscription_items') {
      assert.equal(searchParams.get('subscription'), 'sub_Open');
      return Response.json({data: [{id: 'si_Plus', price: {id: 'price_Month'}, current_period_end: end}], has_more: false});
    }
    if (pathname === '/v1/checkout/sessions') return Response.json({url: 'https://checkout.stripe.com/test'});
    throw new Error('Route de test inattendue');
  });
  const response = await handleRequest(request('/checkout', {account, plan: 'month'}), store, adminToken, start, env);
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error, 'plus_already_active');
  assert.deepEqual(store.status(account, start).plus, {active: true, lifetime: false, until: end * 1000});
  assert.ok(calls.some(([,path,cursor]) => path === '/v1/subscriptions' && cursor === closed.id));
  assert.ok(calls.some(([,path,cursor]) => path === '/v1/subscription_items' && cursor === 'si_Base'));
  assert.ok(calls.every(([method]) => method === 'GET'));
});

test('le statut réconcilie un paiement existant et une ancienne livraison non appliquée peut être rejouée', async t => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE stripe_event (id TEXT PRIMARY KEY NOT NULL, received INTEGER NOT NULL);
    INSERT INTO stripe_event VALUES ('evt_old', 1795733999000)`);
  const store = ledger(db);
  const account = 'c'.repeat(64);
  const end = Math.floor(start / 1000) + 2592000;
  const settings = {PLUS_BILLING_TEST: '1', STRIPE_SECRET_KEY: 'sk_test_fixture', STRIPE_WEBHOOK_SECRET: 'whsec_fixture',
    STRIPE_MONTHLY_PRICE: 'price_Month', STRIPE_YEARLY_PRICE: 'price_Year',
    STRIPE_RETURN_URL: 'https://preprod.example.test/france/'};
  store.saveCustomer(account, 'cus_Existing');
  assert.equal(store.hasStripeEvent('evt_old'), false);
  const record = {id: 'sub_Existing', livemode: false, customer: 'cus_Existing', status: 'active',
    metadata: {carburantradar_account: account}, latest_invoice: {status: 'paid'},
    items: {data: [{price: {id: 'price_Month'}, current_period_end: end}]}};
  let reads = 0;
  t.mock.method(globalThis, 'fetch', async (uri, {method}) => {
    assert.equal(method, 'GET');
    reads++;
    return Response.json(new URL(uri).pathname === '/v1/subscriptions' ? {data: [record], has_more: false} : record);
  });
  const status = () => handleRequest(request('/status', {account, refresh: true}), store, adminToken, start, settings);
  const [left, right] = await Promise.all([status(), status()]);
  for (const response of [left, right]) {
    const result = await response.json();
    assert.equal(result.plus.active, true);
    assert.deepEqual(result.billing.subscription, {status: 'active', plan: 'month', periodEnd: end * 1000,
      paidUntil: end * 1000, cancelAtPeriodEnd: false});
    assert.equal(result.billing.canCheckout, false);
  }
  assert.equal(reads, 2);
  assert.equal(store.hasStripeEvent('evt_old'), false);
  store.saveStripeSubscription(record.id, account, {until: end * 1000, periodEnd: end * 1000, plan: 'month', status: 'active',
    cancelAtPeriodEnd: true}, 'evt_old', start);
  assert.equal(store.hasStripeEvent('evt_old'), true);
  assert.equal(store.billingDetails(account).cancelAtPeriodEnd, true);
});

test('Checkout terminé libère sa tentative précise, puis la suppression reste liée à la résiliation', async t => {
  const store = ledger();
  const account = '3'.repeat(64);
  const env = {PLUS_BILLING_TEST: '1', STRIPE_SECRET_KEY: 'sk_test_local', STRIPE_WEBHOOK_SECRET: 'whsec_local',
    STRIPE_MONTHLY_PRICE: 'price_M', STRIPE_YEARLY_PRICE: 'price_Y', STRIPE_RETURN_URL: 'https://example.test/france/'};
  const subscriptions = [];
  const checkouts = [];
  const price = {id: 'price_M', active: true, livemode: false, currency: 'eur', unit_amount: 100,
    recurring: {interval: 'month', interval_count: 1}};
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const path = new URL(url).pathname;
    if (path === '/v1/prices/price_M') return Response.json(price);
    if (path === '/v1/customers') return Response.json({id: 'cus_Local'});
    if (path === '/v1/subscriptions') return Response.json({data: subscriptions, has_more: false});
    if (path === '/v1/checkout/sessions') {
      const session = {object: 'checkout.session', id: 'cs_test_' + (checkouts.length + 1), livemode: false,
        mode: 'subscription', client_reference_id: options.body.get('client_reference_id'), customer: options.body.get('customer'),
        metadata: {carburantradar_attempt: options.body.get('metadata[carburantradar_attempt]')}};
      checkouts.push(session);
      return Response.json({...session, url: 'https://checkout.stripe.com/test'});
    }
    const sub = subscriptions.find(s => path === '/v1/subscriptions/' + s.id);
    if (sub) return Response.json(sub);
    throw new Error('appel Stripe inattendu : ' + path);
  });
  const open = async () => {
    const res = await handleRequest(request('/checkout', {account, plan: 'month'}), store, adminToken, start, env);
    assert.equal(res.status, 200);
    const session = checkouts.at(-1);
    const sub = {id: 'sub_' + checkouts.length, customer: session.customer, livemode: false, status: 'active',
      metadata: {carburantradar_account: account}, items: {data: [{price, current_period_end: start / 1000 + 3600}]},
      latest_invoice: {status: 'paid'}};
    subscriptions.push(sub);
    return {...session, status: 'complete', subscription: sub.id};
  };
  const deliver = async (id, type, object) => {
    const raw = JSON.stringify({id: 'evt_' + id, type, livemode: false, data: {object}});
    const timestamp = Math.floor(start / 1000);
    const hash = createHmac('sha256', env.STRIPE_WEBHOOK_SECRET).update(timestamp + '.' + raw).digest('hex');
    const webhook = new Request('https://example.test/stripe/webhook', {method: 'POST', body: raw,
      headers: {'Stripe-Signature': 't=' + timestamp + ',v1=' + hash}});
    assert.equal((await handleRequest(webhook, store, adminToken, start, env)).status, 200);
  };
  const cancel = async () => {
    const sub = subscriptions.at(-1);
    sub.status = 'canceled';
    await deliver(sub.id, 'customer.subscription.deleted', sub);
  };
  const completed = 'checkout.session.completed';
  const legacyAt = start - 7200000;
  const legacyKey = crypto.randomUUID();
  store.sql.exec('INSERT INTO stripe_checkout VALUES (?, ?, ?, ?)', account, legacyKey, 'month', legacyAt + 3600000);
  const legacy = await handleRequest(request('/checkout', {account, plan: 'month'}), store, adminToken, legacyAt, env);
  assert.equal(legacy.status, 200);
  assert.equal(checkouts[0].metadata.carburantradar_attempt, null);
  assert.equal(store.hasPendingCheckout(account, legacyAt), true);
  const first = await open();
  assert.ok(first.metadata.carburantradar_attempt);
  for (const [i, change] of [{metadata: {}}, {status: 'open'}, {customer: 'cus_Other'},
    {client_reference_id: '4'.repeat(64)}, {id: 'cs_test_other'}].entries()) {
    await deliver('mismatch' + i, completed, {...first, ...change});
    assert.equal(store.hasPendingCheckout(account, start), true);
  }
  await deliver('first', completed, first);
  assert.equal(store.hasPendingCheckout(account, start), false);
  await assert.rejects(eraseBillingAccount(store, env, account, start), {code: 'stripe_subscription_pending'});
  await cancel();
  const second = await open();
  await deliver('first', completed, first);
  await deliver('oldCopy', completed, first);
  assert.equal(store.hasPendingCheckout(account, start), true);
  await deliver('second', completed, second);
  await cancel();
  await eraseBillingAccount(store, env, account, start);
  assert.equal(store.isErased(account), true);
});

test('le transport Web Push chiffre le message et refuse les domaines hors liste', async t => {
  const {sendNotification} = await import('../src/web-push.mjs');
  const pair = await crypto.subtle.generateKey({name: 'ECDSA', namedCurve: 'P-256'}, true, ['sign', 'verify']);
  const subscriber = await crypto.subtle.generateKey({name: 'ECDH', namedCurve: 'P-256'}, true, ['deriveBits']);
  const base64 = buffer => Buffer.from(buffer).toString('base64url');
  const env = {
    VAPID_PRIVATE_KEY: (await crypto.subtle.exportKey('jwk', pair.privateKey)).d,
    VAPID_PUBLIC_KEY: base64(await crypto.subtle.exportKey('raw', pair.publicKey)),
  };
  const sub = {
    endpoint: 'https://fcm.googleapis.com/fcm/send/fixture',
    keys: {p256dh: base64(await crypto.subtle.exportKey('raw', subscriber.publicKey)), auth: base64(new Uint8Array(16))},
  };
  let responseStatus = 201;
  const transport = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, sub.endpoint);
    assert.equal(options.redirect, 'manual');
    assert.equal(options.headers['Content-Encoding'], 'aes128gcm');
    assert.match(options.headers.Authorization, /^vapid t=[\w.-]+, k=/);
    assert.ok(options.body instanceof Uint8Array);
    assert.doesNotMatch(Buffer.from(options.body).toString(), /notification fictive/);
    return new Response(null, {status: responseStatus, headers: {Location: 'https://example.invalid/'}});
  });
  assert.deepEqual(await sendNotification({...sub, endpoint: 'https://example.invalid/'}, 'test', 'notification fictive', env),
    {ok: false, expire: false});
  assert.equal(transport.mock.callCount(), 0);
  assert.deepEqual(await sendNotification(sub, 'test', 'notification fictive', env), {ok: true});
  assert.equal(transport.mock.callCount(), 1);
  responseStatus = 307;
  assert.deepEqual(await sendNotification(sub, 'test', 'notification fictive', env), {ok: false, expire: false});
  assert.equal(transport.mock.callCount(), 2);
});

test('la bascule conserve les alertes historiques et transfère uniquement une alerte active et vérifiée', async () => {
  const {runCutoverAlerts} = await import('../src/alert-cutover.mjs');
  const keys = ['active', 'paused', 'unverified', 'other-owner'].map(name => ({name}));
  const active = [{account: 'a', id: 'moved'}, {account: 'b', id: 'other-owner'}];
  const owners = {
    active: active[0],
    paused: {account: 'a', id: 'paused'},
    'other-owner': {account: 'c', id: 'other-owner'},
  };
  const env = {
    LEGACY_SUBS: {list: async () => ({list_complete: true, keys})},
    MIGRATION_REGISTRY: {getByName: () => ({alertTransfer: async key => owners[key]})},
    PLUS_ALERTS_DELIVERY: '1', PLUS: {}, PLUS_ADMIN_TOKEN: 'fixture',
    VAPID_PRIVATE_KEY: 'fixture', VAPID_PUBLIC_KEY: 'fixture',
  };
  const events = [];
  const legacy = async (_event, bindings) => events.push(['legacy', ...(await bindings.SUBS.list()).keys.map(key => key.name)]);
  const loadPages = async function* () { yield active; };
  const deliver = async (_env, _send, _stations, pages) => events.push(['plus', ...pages.flat()]);
  await runCutoverAlerts(null, env, {}, legacy, {loadPages, deliver});
  assert.deepEqual(events, [['legacy', 'paused', 'unverified', 'other-owner'], ['plus', ...active]]);
  events.length = 0;
  await runCutoverAlerts(null, env, {}, legacy, {loadPages: () => { throw new Error('Plus indisponible'); }, deliver});
  assert.deepEqual(events, [['legacy', 'active', 'paused', 'unverified', 'other-owner']]);
  events.length = 0;
  await runCutoverAlerts(null, {...env, REHEARSAL_FIXTURE_ONLY: '1'}, {}, legacy, {loadPages, deliver});
  assert.deepEqual(events, []);
});


const contestEnv = {CONTEST_OPENS_AT: '2027-01-08T18:00:00+01:00'};
const contestStart = Date.parse(contestEnv.CONTEST_OPENS_AT);

test('contest stays closed without a date and closes exactly four days after opening', () => {
  assert.deepEqual(contestWindow({}, contestStart), {open: false});
  assert.equal(contestWindow(contestEnv, contestStart - 1).open, false);
  assert.equal(contestWindow(contestEnv, contestStart).open, true);
  assert.equal(contestWindow(contestEnv, contestStart + 4 * 86400000).open, false);
});

test('registration is idempotent and is removed when its account is erased', () => {
  const db = new DatabaseSync(':memory:');
  const store = ledger(db);
  const entry = {account: 'test', email: 'test@example.org', name: 'Alex Plein', instagram: '@AlexPlein', follows: true};
  assert.throws(() => registerContest(store, contestEnv, entry, contestStart - 1), {message: 'contest_closed'});
  assert.deepEqual(registerContest(store, contestEnv, entry, contestStart), {registered: true});
  registerContest(store, contestEnv, {...entry, name: 'Autre nom'}, contestStart + 1);
  assert.deepEqual(db.prepare('SELECT name, instagram FROM contest_entry').all().map(row => [row.name, row.instagram]),
    [['Alex Plein', 'alexplein']]);
  store.erase('test');
  assert.equal(db.prepare('SELECT count(*) AS total FROM contest_entry').get().total, 0);
});

test('proxy requires the entered address to match the authenticated account', async () => {
  const request = new Request('https://example.org/plus/contest/register', {
    method: 'POST', body: JSON.stringify({email: 'someone@example.org'}),
  });
  const result = await forwardPlus(request, {PLUS: {fetch: () => assert.fail('forwarded')}}, {},
    () => ({email: 'test@example.org', created: 1}));
  assert.equal(result.status, 400);
  assert.equal((await result.json()).error, 'contest_email_mismatch');
});

test('direct contest entry needs only a contact address and a verified Instagram subscription', async () => {
  const store = ledger();
  const end = contestStart + 4 * 86400000;
  const entry = {email: 'contact@example.org', name: 'Camille', instagram: '@Camille.test', follows: true};
  const env = {PLUS: {fetch: (target, init) => handleRequest(new Request(target, init), store, adminToken, contestStart, contestEnv)}};
  const enter = body => forwardPlus(new Request('https://example.org/plus/contest/enter', {
    method: 'POST', headers: {'CF-Connecting-IP': '192.0.2.1'}, body: JSON.stringify(body),
  }), env, {}, () => assert.fail('sign-in requested'));
  assert.equal((await enter({...entry, email: 'invalid'})).status, 400);
  assert.deepEqual(await (await enter(entry)).json(), {registered: true});
  assert.deepEqual(await (await enter({...entry, instagram: 'camille.test', email: 'other@example.org'})).json(), {registered: true});
  assert.equal(store.contestAdmin(contestStart, 0).entries.length, 1);
  await assert.rejects(store.drawContest(contestStart, end), {message: 'contest_no_eligible_entries'});
  const verified = await handleRequest(request('/contest/verify', {account: 'ig:camille.test', verified: true}, {authorization: 'Bearer ' + adminToken}),
    store, adminToken, contestStart, contestEnv);
  assert.equal(verified.status, 200);
  assert.equal((await store.drawContest(contestStart, end)).name, 'Camille');
  assert.throws(() => store.deleteGift(store.adminGifts(0).codes[0].id,1,end), {message:"gift_protected"});
  const delivery = store.startContestDelivery(contestStart);
  assert.equal(delivery.email, entry.email);
  assert.equal((await store.preview('different-cr-account', delivery.code, end)).months, 1);
  await store.redeem('different-cr-account', delivery.code, end);
  await assert.rejects(store.redeem('second-cr-account', delivery.code, end), {message: 'code_used_up'});
});

test('contest admin requires authorization and waits for closure', async () => {
  const store = ledger();
  const result = await handleRequest(request('/contest/draw', {}), store, adminToken, contestStart, contestEnv);
  assert.equal(result.status, 403);
  const admin = {authorization: 'Bearer ' + adminToken};
  const early = await handleRequest(request('/contest/draw', {}, admin), store, adminToken, contestStart, contestEnv);
  assert.equal(early.status, 409);
  assert.equal((await early.json()).error, 'contest_still_open');
});

test('one verified winner gets a one-month code bound to their account', async () => {
  const store = ledger();
  const end = contestStart + 4 * 86400000;
  for (const id of ['other', 'winner']) store.registerContest(contestStart, id, id + '@example.org', id, id, contestStart);
  await assert.rejects(store.drawContest(contestStart, end), {message: 'contest_no_eligible_entries'});
  store.verifyContest(contestStart, 'winner', true);
  const first = await store.drawContest(contestStart, end);
  assert.equal(first.name, 'winner');
  assert.deepEqual({...await store.drawContest(contestStart, end)}, first);
  assert.throws(() => store.deleteGift(store.adminGifts(0).codes[0].id,1,end), {message:"gift_protected"});
  const delivery = store.startContestDelivery(contestStart);
  assert.throws(() => store.startContestDelivery(contestStart), {message: 'contest_delivery_unavailable'});
  await assert.rejects(store.preview('other', delivery.code, end), {message: 'code_invalid'});
  assert.equal((await store.preview('winner', delivery.code, end)).months, 1);
  store.finishContestDelivery(contestStart, true);
  assert.equal(store.contestAdmin(contestStart, 0).winner.delivery, 'sent');
  assert.throws(() => store.startContestDelivery(contestStart), {message: 'contest_delivery_unavailable'});
});

test('les alertes italiennes emploient une seule journée officielle récente', async () => {
  const {italianAlertPrices} = await import('../src/italian-alert-prices.mjs');
  const now = Date.parse('2026-12-16T05:10:00Z');
  const alert = {lat:41.90,lon:12.49,rayon:5};
  const files = {
    index:{RM:[41.8,12.4,42,12.8]},
    RM:{
      '1':[41.90,12.49,'','Roma A','Roma',{'2026-12-15':[1500,1700,null,null,1200,700]}],
      '2':[41.91,12.49,'','Roma B','Roma',{'2026-12-14':[1600,1800,null,null,1200,700]}],
      '3':[41.99,12.75,'','Roma C','Roma',{'2026-12-15':[1400,1600,null,null,1200,700]}],
    },
  };
  const read = async name => files[name];
  const prices = await italianAlertPrices(alert, now, read);
  assert.deepEqual(prices.map(station => [station.id,station.metano_prix]), [['1',1.2]]);
  assert.deepEqual(await italianAlertPrices(alert, now + 86400000, read), []);
});

test('un invité conserve ses crédits et reste exclu des opérations liées au compte', async () => {
  const {issueGuestToken} = await import('../src/guest-credits.mjs');
  const token = await issueGuestToken(adminToken);
  const store = ledger();
  store.initialCredits = 10;
  const env = {PLUS_ADMIN_TOKEN: adminToken, PLUS: {
    fetch: (url, init) => handleRequest(new Request(url, init), store, adminToken, start),
  }};
  const call = (action, bearer = token) => forwardPlus(new Request('https://test.invalid/plus/' + action, {
    method:'POST', headers:{authorization:'Bearer ' + bearer}, body:'{}',
  }), env, {}, async () => null, async () => false);
  assert.equal((await (await call('status')).json()).credits, 10);
  assert.equal((await (await call('claim')).json()).credits, 11);
  assert.equal((await (await call('status')).json()).credits, 11);
  assert.equal((await call('checkout')).status, 401);
  assert.equal((await call('status', token.slice(0, -1) + (token.endsWith('a') ? 'b' : 'a'))).status, 401);
  assert.equal(store.status('existing', start).credits, 10);
  store.debit('existing', 1, 'trip', start);
  assert.equal(store.status('existing', start).credits, 9);
});

test('un trajet international utilise les prix officiels avant de débiter et se rejoue sans nouveau débit', async () => {
  const store = ledger();
  const id = crypto.randomUUID();
  const env = {PLUS_TRIP_PREVIEW:'1'};
  const params = {country:'italie',origin:{lat:41.9,lon:12.49},destination:{lat:41.95,lon:12.62},
    fuel:'gasolio',liters:40,consumption:6};
  const stations = [
    {id:'roma-a',lat:41.9,lon:12.49,km:1,minutes:3,price:0.01},
    {id:'roma-b',lat:41.91,lon:12.5,km:2,minutes:4},
  ];
  const comparison = {direct:{km:15,minutes:20},stations};
  const original = globalThis.fetch;
  let available = false;
  globalThis.fetch = async () => Response.json({results:available ? stations.map((station,index) => ({
    id:station.id, geom:{lat:station.lat,lon:station.lon}, gasolio_prix:1.55+index/10,
  })) : []});
  try {
    const run = value => handleRequest(request('/trip/complete',{account:'guest:fixture',id,params,comparison:value,confirm:true}),
      store,adminToken,start,env);
    assert.equal((await run(comparison)).status,422);
    assert.equal(store.status('guest:fixture',start).credits,5);
    available = true;
    const response = await run(comparison);
    assert.equal(response.status,200);
    const completed = await response.json();
    assert.equal(completed.credits,4);
    assert.equal(completed.result.choices[0].station.price,1.55);
    assert.equal((await (await run(comparison)).json()).credits,4);
  } finally { globalThis.fetch = original; }
});

test('suppression admin, historique et protection des droits acquis', async () => {
  const store = ledger();
  const now = Date.now();
  const {code} = await store.issue({months:1,maxUses:2},now);
  const {id} = store.adminGifts(0).codes[0];
  const remove = (usesLeft, confirm=true, headers={authorization:'Bearer '+adminToken}) =>
    handleRequest(request('/gifts/delete',{id,usesLeft,confirm},headers),store,adminToken,now);
  assert.equal((await remove(2,true,{})).status,403);
  assert.equal((await remove(2,false)).status,400);
  await store.redeem('a',code,now);
  assert.equal((await remove(2)).status,409);
  assert.deepEqual(await (await remove(1)).json(),{removed:true});
  assert.equal(store.adminGifts(0).codes.length,0);
  assert.equal(store.adminGiftUses(id,0).uses.length,1);
  assert.equal((await remove(1)).status,404);
  await assert.rejects(store.redeem('b',code,now),{message:'code_used_up'});
  assert.ok(store.row('SELECT gift_until FROM member WHERE account = ?', 'a').gift_until>now);
});

for (const status of [201, 503]) test('concours direct, mail simulé et résultat vidéo HTTP ' + status, async t => {
  const {contestVideo} = await import('../src/contest-video.mjs');
  const store = ledger();
  const end = contestStart + 4 * 86400000;
  const env = {...contestEnv, CONTEST_MAIL_LIVE: '1', BREVO_API_KEY: 'fake'};
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({url, mail: JSON.parse(init.body)});
    return new Response(null, {status});
  });
  t.mock.method(Date, 'now', () => end);
  const admin = {authorization: 'Bearer ' + adminToken};
  const action = (name, body = {}) => handleRequest(request('/contest/' + name, body, admin), store, adminToken, end, env);
  const video = async () => (await contestVideo(new Request('https://example.org', {headers: {authorization: 'Bearer test'}}), {
    CONTEST_VIDEO: {fetch: async () => new Response(null)},
    PLUS_ADMIN_TOKEN: adminToken,
    PLUS: {fetch: (url, init) => handleRequest(new Request(url, init), store, adminToken, end, env)},
  })).json();
  registerContest(store, env, {email: 'contact@example.org', name: 'Camille', instagram: '@compte.test',
    follows: true, rateKey: 'a'.repeat(64)}, contestStart, true);
  assert.equal((await action('draw')).status, 409);
  assert.equal((await action('verify', {account: 'ig:compte.test', verified: true})).status, 200);
  assert.equal((await action('draw')).status, 200);
  const pending = {opensAt: contestStart, closesAt: end, ready: false};
  assert.deepEqual(await video(), pending);
  assert.equal(calls.length, 0);
  const sent = status === 201;
  assert.equal((await action('send')).status, sent ? 200 : 409);
  assert.equal((await action('send')).status, 409);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.brevo.com/v3/smtp/email');
  const {mail} = calls[0];
  assert.deepEqual(mail.to, [{email: 'contact@example.org'}]);
  assert.equal(store.contestAdmin(contestStart, 0).winner.delivery, sent ? 'sent' : 'review');
  assert.deepEqual(await video(), sent ? {...pending, ready: true, name: 'Camille'} : pending);
  if (!sent) return;
  const [code] = mail.textContent.match(/[A-F0-9]{4}(?:-[A-F0-9]{4}){5}/);
  assert.ok(mail.textContent.includes('#cadeau=' + code));
  assert.equal((await store.preview('different-cr-account', code, end)).months, 1);
  await store.redeem('different-cr-account', code, end);
  await assert.rejects(store.redeem('second-cr-account', code, end), {message: 'code_used_up'});
});


function contestFixture(t, mailStatus = 201, count = 2) {
  const store = ledger();
  const close = contestStart + 4 * 86400000;
  const results = Array.from({length: count}, (_, i) => ({instagram: 'test' + i, follows: i === count - 1}));
  for (const {instagram} of results) {
    store.registerContest(contestStart, 'ig:' + instagram, instagram + '@example.org', 'Public' + instagram, instagram, contestStart);
  }
  const report = {edition: contestStart, owner: 'demo', checkedAt: close, results};
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push(JSON.parse(init.body));
    return new Response(null, {status: mailStatus});
  });
  const env = {...contestEnv, CONTEST_AUTO_EDITION: String(contestStart), CONTEST_OWNER: 'demo',
    CONTEST_MAIL_LIVE: '1', BREVO_API_KEY: 'fake', CONTEST_CHECKS: {fetch: async (_, init) => {
      assert.deepEqual(JSON.parse(init.body), {edition: contestStart, owner: 'demo',
        participants: results.map(r => r.instagram).sort()});
      return Response.json(report);
    }}};
  return {store, report, calls, env, run: (delta = 0) => closeContest(store, env, () => close + delta)};
}

test('clôture automatique concurrente sur plusieurs pages, un seul mail', async t => {
  const {run, calls, store} = contestFixture(t, 201, 53);
  await Promise.all([run(), run()]);
  assert.equal(await run(), 'sent');
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].to, [{email: 'test52@example.org'}]);
  assert.equal(store.contestAdmin(contestStart, 0).winner.name, 'Publictest52');
});

test('clôture automatique sans relance après incident mail', async t => {
  const {run, calls} = contestFixture(t, 503);
  assert.equal(await run(), 'review');
  assert.equal(await run(), 'review');
  assert.equal(calls.length, 1);
});

test('clôture bloquée si la preuve est ambiguë, ancienne ou incomplète', async t => {
  const {run, calls, store, report, env} = contestFixture(t);
  const [a,b] = report.results;
  assert.equal(await run(-1), 'outside_window');
  assert.equal(await run(86400000), 'outside_window');
  assert.equal(await run(3600001), 'waiting');
  for (const patch of [{edition: 0}, {owner: 'autre'}, {checkedAt: report.checkedAt + 1},
    {checkedAt: report.checkedAt - 1}, {results: [b,b]}, {results: [a,{...b,follows:'true'}]},
    {results: [b]}, {results: [a,{...b,instagram:'tiers'}]}, {results: [a,{...b,follows:false}]}]) {
    env.CONTEST_CHECKS.fetch = async () => Response.json({...report,...patch});
    assert.ok(['waiting','review','no_eligible'].includes(await run()));
    const snapshot = store.contestAdmin(contestStart, 0);
    assert.equal(snapshot.winner, null);
    assert.ok(snapshot.entries.every(row => !row.verified));
  }
  env.CONTEST_CHECKS.fetch = async () => new Response(null, {status: 503});
  assert.equal(await run(), 'waiting');
  delete env.CONTEST_AUTO_EDITION;
  assert.equal(await run(), 'disabled');
  assert.equal(calls.length, 0);
});

test('la clôture respecte les interventions manuelles', async t => {
  const {run, calls, store, report} = contestFixture(t);
  store.verifyContest(contestStart, 'ig:test0', true);
  assert.equal(await run(), 'review');
  await store.drawContest(contestStart, report.checkedAt);
  assert.equal(await run(), 'pending');
  assert.equal(calls.length, 0);
});

test('relevé privé lié à une édition, source unique et mail obligatoire', async t => {
  const {run, calls, env, report} = contestFixture(t);
  env.CONTEST_REPORTS = {get: async (key, type) => {
    assert.equal(key, 'checks:' + contestStart);
    assert.equal(type, 'json');
    return report;
  }};
  assert.equal(await run(), 'configuration');
  delete env.CONTEST_CHECKS;
  env.CONTEST_MAIL_LIVE = '0';
  assert.equal(await run(), 'configuration');
  assert.equal(calls.length, 0);
  env.CONTEST_MAIL_LIVE = '1';
  assert.equal(await run(), 'sent');
  assert.equal(calls.length, 1);
});

test('le suivi du concours reste privé et masque les erreurs du fournisseur', async t => {
  const {run, store, env, report} = contestFixture(t);
  const admin = {authorization: 'Bearer ' + adminToken};
  const read = async (delta = 0, path = 'admin') => (await handleRequest(
    request('/contest/' + path, {}, admin), store, adminToken, report.checkedAt + delta, env)).json();
  assert.equal((await read(-1)).automation, 'scheduled');
  assert.equal((await read()).automation, 'not_started');
  env.CONTEST_CHECKS.fetch = async () => { throw Error('private-detail'); };
  await assert.rejects(run());
  const failed = await read();
  assert.equal(failed.automation, 'unavailable');
  assert.equal(failed.lastCheck, report.checkedAt);
  assert.ok(!JSON.stringify(failed).includes('private-detail'));
  assert.ok(!('lastCheck' in await read(0, 'status')));
  env.CONTEST_CHECKS.fetch = async () => new Response(null, {status: 503});
  await run(60000);
  assert.equal((await read(60000)).automation, 'waiting');
  assert.equal((await read(86400000)).automation, 'expired');
  delete env.CONTEST_AUTO_EDITION;
  assert.equal((await read()).automation, 'disabled');
});
