import {DurableObject} from 'cloudflare:workers';
import {MigrationInventory, MigrationRegistry, MigrationReviews, MigrationSecureAccounts} from '../src/proxy-candidate.mjs';
import {migrationProxyFetch} from '../src/migration-proxy.mjs';
import {PlusState} from '../src/index.mjs';
import {legacyFingerprint} from '../src/legacy-registry.mjs';
import {sealKvBackup, restoreKvBackup} from '../src/kv-backup.mjs';
import {ItalyRefresh} from '../src/italy-refresh-state.mjs';
import {ItalyImport, runDailyItalyImport, italyManifest, italyReadSnapshot} from '../src/italy-import.mjs';

export {MigrationInventory, MigrationReviews, PlusState};
const localEnv = env => ({...env, PLUS: {fetch: (url, options) =>
  env.PLUS_STATE.getByName('fixture-plus').fetch(url, options)}, VERIFICATION_MAIL: {fetch: (url, options) =>
  env.FIXTURE_MAIL.getByName('fixture-mail').fetch(url, options)}});
export class FixtureRegistry extends MigrationRegistry {
  constructor(ctx, env) { super(ctx, localEnv(env)); }
}
export class FixtureAccounts extends MigrationSecureAccounts {
  constructor(ctx, env) { super(ctx, localEnv(env)); }
}
export class FixtureMail extends DurableObject {
  async fetch(request) {
    const {email, kind, code} = await request.json();
    if (!email.endsWith('@example.invalid')) return new Response(null, {status: 403});
    if (code) await this.ctx.storage.put(email + ':' + kind, code);
    return new Response(null, {status: 204});
  }
  code(email, kind) { return this.ctx.storage.get(email + ':' + kind); }
}
export class FixtureItalyRefresh extends ItalyRefresh {
  constructor(ctx,env){super(ctx,env);this.importer=new ItalyImport(env.DB_ITALIE,{minCount:1});}
}

const check = (truth, step) => { if (!truth) throw new Error('Fixture failed: ' + step); };
const kept = 'keep@example.invalid', erased = 'erase@example.invalid';
const oldSession = 'session:' + 'a'.repeat(43);
const oldPush = 'sub_123_fixture', ambiguous = 'sub_456_unknown';
const profile = {favs: {'1': true}, names: {'1': 'Test'}, prefs: {fuel: 'E10'}, reps: [], vehicles: [{name: 'Car'}]};
const push = JSON.stringify({lat: 48.85, lon: 2.35, carburant: 'E10', rayon: 5, seuil: 3,
  sub: {endpoint: 'https://fcm.googleapis.com/fcm/send/fixture', keys: {p256dh: 'a'.repeat(87), auth: 'b'.repeat(22)}}});
const password = 'fixture-password-unique';

export async function exercise(env, ctx, inventoryStep, reviewOperator) {
  const now = Date.now();
  const created = now - 86400000;
  for (const kv of [env.LEGACY_USERS, env.LEGACY_SUBS, env.RESTORE_USERS, env.RESTORE_SUBS, env.PARTIAL_USERS, env.PARTIAL_SUBS]) {
    const page = await kv.list({limit: 1});
    check(!page.keys.length && page.list_complete, 'fresh isolation');
  }
  for (const db of [env.DB_STATS, env.RESTORE_STATS, env.DB_ITALIE]) {
    const {results} = await db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT IN ('_cf_KV', 'd1_migrations')").all();
    check(!results.length, 'fresh D1 isolation');
  }
  const register = env.MIGRATION_REGISTRY.getByName('independent-registry');
  const reviews = reviewOperator ?? register;
  const secure = env.SECURE_ACCOUNTS.getByName('accounts');
  const mail = env.FIXTURE_MAIL.getByName('fixture-mail');
  for (const email of [kept, erased]) await env.LEGACY_USERS.put('user:' + email,
    JSON.stringify({email, cree: created, donnees: profile, hash: 'old-not-imported', sel: 'old'}));
  await env.LEGACY_USERS.put(oldSession, erased);
  for (const id of [oldPush, ambiguous]) await env.LEGACY_SUBS.put(id, push);
  check(!await register.signupAllowed('new@example.invalid'), 'closed before inventory');
  check(await inventoryStep(), 'inventory complete');
  check(await register.signupAllowed('new@example.invalid') && !await register.signupAllowed(kept), 'reserved historical address');
  const source = {USERS: env.LEGACY_USERS, SUBS: env.LEGACY_SUBS};
  const secret = crypto.getRandomValues(new Uint8Array(32));
  const archive = await sealKvBackup(source, secret, now, 86400000);
  await env.DB_STATS.prepare('CREATE TABLE usage_days(uid TEXT, jour TEXT, pays TEXT, email TEXT, ville TEXT, PRIMARY KEY(uid, jour))').run();
  await env.DB_STATS.prepare('INSERT INTO usage_days VALUES (?, ?, ?, ?, ?)').bind('one', '2026-12-01', 'france', erased, 'fixture').run();
  await env.DB_STATS.prepare('INSERT INTO usage_days VALUES (?, ?, ?, ?, ?)').bind('two', '2026-12-01', 'italie', kept, 'retained fixture').run();
  const snapshot = (await env.DB_STATS.prepare('SELECT * FROM usage_days ORDER BY uid').all()).results;
  let writes = 0;
  let confirmedPartialWrites = 0;
  let partialLists = 0;
  const partial = {
    USERS: {list: (...args) => {
      partialLists++;
      // A stale negative listing is explicitly injected after a successful
      // write, as observed on real KV. The registry must reject before calling it.
      return confirmedPartialWrites ? Promise.resolve({keys:[],list_complete:true}) : env.PARTIAL_USERS.list(...args);
    }, put: async (...args) => {
      if (++writes === 2) throw new Error('fixture partial');
      await env.PARTIAL_USERS.put(...args); confirmedPartialWrites++;
    }},
    SUBS: env.PARTIAL_SUBS,
  };
  let failed = false, rejected = false;
  // Synthetic, stable destination identities for this single isolated fixture.
  // Production operators pass the independently verified real namespace IDs.
  const partialIds={USERS:env.REHEARSAL_PARTIAL_USERS_ID||'1'.repeat(32),SUBS:'2'.repeat(32)};
  try { await restoreKvBackup(archive, secret, partial, register, now, partialIds); } catch(e) { failed = e?.message==='fixture partial'; }
  const staleListing=await partial.USERS.list();
  check(staleListing.keys.length===0&&staleListing.list_complete,'stale negative listing');
  const listsBeforeRetry=partialLists;
  try { await restoreKvBackup(archive, secret, partial, register, now, partialIds); } catch (e) { rejected = e?.message === 'Restore targets already reserved; quarantine'; }
  // Read-after-write list() is not a reliable assertion in real Workers KV.
  // The durable reservation must reject the retry before any additional put.
  check(failed && rejected && writes === 2 && confirmedPartialWrites === 1 && partialLists===listsBeforeRetry, 'partial quarantine');
  const call = (path, body, token) => migrationProxyFetch(new Request('https://fixture.example.invalid' + path, {
    method: body === undefined ? 'GET' : 'POST', headers: {'Content-Type': 'application/json',
      'CF-Connecting-IP': '198.51.100.1', ...(token && {Authorization: 'Bearer ' + token})},
    ...(body !== undefined && {body: JSON.stringify(body)}),
  }), localEnv(env), ctx);
  const activate = async email => {
    const reviewId = await register.requestReview(email, 'review');
    const evidence = crypto.randomUUID();
    check(await reviews.resolveReview(email, reviewId, {decision:'approved', proofClass:'documented_prior_control', evidence, reviewer:crypto.randomUUID()}), 'independent review');
    const token = await reviews.issueClaim(email, {method:'independent_review', evidence, reviewId});
    check((await call('/account/migration/claim', {email, claim: token})).status === 202, 'claim');
    check((await call('/account/migration/claim', {email, claim: token})).status === 400, 'one use');
    const code = await mail.code(email, 'reset');
    check((await call('/account/reset', {password, code})).status === 200, 'new password from mailbox');
    const response = await call('/login', {email, password});
    check(response.status === 200, 'login');
    return (await response.json()).token;
  };
  const tokenA = await activate(kept);
  const tokenB = await activate(erased);
  check((await call('/account', undefined, oldSession.slice(8))).status === 401, 'old session refused');
  const account = await (await call('/account', undefined, tokenA)).json();
  check(account.data?.vehicles?.[0]?.name === 'Car' && account.data?.names?.['1'] === 'Test', 'preserved profile');
  const beforeCredits=await call('/plus/status', {}, tokenA);
  check(beforeCredits.status===200&&(await beforeCredits.json()).credits===10,'credits linked');
  const evidence = {method: 'verified_device_review', evidence: crypto.randomUUID(), fingerprint: await legacyFingerprint(push)};
  check(await register.approvePush(erased, created, oldPush, evidence), 'verified alert import');
  check(!await register.approvePush(kept, created, oldPush, evidence), 'alert isolation');
  let state = await (await call('/plus/status', {}, tokenB)).json();
  check(state.credits === 10 && state.alerts.length === 1 && state.alerts[0].paused && !state.alerts[0].active, 'paused import without debit');
  check((await call('/unsubscribe', {key: oldPush}, tokenA)).status === 404, 'unauthorized alert');
  check((await call('/account/delete', {password}, tokenB)).status === 202, 'delete link');
  const deletionCode = await mail.code(erased, 'delete');
  const result = await call('/account/confirm-delete', {code: deletionCode});
  check([200,503].includes(result.status), 'delete result');
  if (result.status !== 200) {
    let retry;
    for (let i = 0; i < 5; i++) { retry = await secure.resumeDeletion(erased, created); if (retry.status === 200) break; }
    check(retry.status === 200, 'resume');
  }
  const target = {USERS: env.RESTORE_USERS, SUBS: env.RESTORE_SUBS};
  const restored = await restoreKvBackup(archive, secret, target, register, now, {USERS:env.REHEARSAL_RESTORE_USERS_ID||'3'.repeat(32),SUBS:env.REHEARSAL_RESTORE_SUBS_ID||'4'.repeat(32)});
  check(restored.accounts === 1 && restored.subscriptions === 1, 'safe restoration');
  // The counts and durable markers prove the write set. Check the retained
  // values too, allowing bounded propagation time on real KV, then inspect
  // all key sets independently from the Cloudflare administration API.
  let keptValue=null, retainedPush=null;
  for(let i=0;i<25;i++){
    [keptValue,retainedPush]=await Promise.all([target.USERS.get('user:'+kept),target.SUBS.get(ambiguous)]);
    if(keptValue!==null&&retainedPush===push)break;
    if(i<24)await new Promise(resolve=>setTimeout(resolve,2500));
  }
  check(keptValue!==null&&JSON.parse(keptValue).cree===created&&retainedPush===push&&
    await target.USERS.get('user:' + erased) === null && await target.USERS.get(oldSession) === null &&
    await target.SUBS.get(oldPush) === null, 'tombstones');
  await env.RESTORE_STATS.prepare('CREATE TABLE usage_days(uid TEXT, jour TEXT, pays TEXT, email TEXT, ville TEXT, PRIMARY KEY(uid, jour))').run();
  for (const row of snapshot) if (!row.email || !await register.hasAccount(row.email)) {
    await env.RESTORE_STATS.prepare('INSERT INTO usage_days VALUES (?, ?, ?, ?, ?)').bind(row.uid, row.jour, row.pays, row.email, row.ville).run();
  }
  const restoredStats = (await env.RESTORE_STATS.prepare('SELECT * FROM usage_days ORDER BY uid').all()).results;
  check(restoredStats.length===1&&restoredStats[0].email===kept&&restoredStats[0].uid==='two', 'D1 erase replay');
  check((await call('/account', undefined, tokenB)).status === 401, 'session revoked');
  const afterCredits=await call('/plus/status', {}, tokenA);
  check(afterCredits.status===200&&(await afterCredits.json()).credits===10,'unaffected account');
  const importJob=env.ITALY_REFRESH.getByName('italy-refresh-fixture');
  await importJob.initialize();
  const day=new Date().toISOString().slice(0,10);
  const rows=Array.from({length:33},(_,i)=>({id:String(i+1),gestore:'Fixture',bandiera:'Fixture',
    adresse:'Via prova',ville:'Roma',provincia:'RM',lat:41.9,lon:12.5,
    benzina_prix:1.7,gasolio_prix:null,gpl_prix:null,metano_prix:null}));
  const manifest=await italyManifest(rows);
  const stage=await importJob.begin({day,...manifest});
  const [same,conflict]=await Promise.allSettled([importJob.begin({day,...manifest}),importJob.begin({day,count:33,digest:'b'.repeat(64)})]);
  check(same.status==='fulfilled'&&same.value.run===stage.run&&conflict.status==='rejected','italy import lock');
  const firstItalyBatch=await importJob.append({run:stage.run,offset:0,rows:rows.slice(0,32)});
  check(firstItalyBatch.next===32,'italy first batch');
  check((await importJob.append({run:stage.run,offset:0,rows:rows.slice(0,32)})).replayed,'italy idempotent');
  let italyFixtureBatchWrites=firstItalyBatch.measuredWrites;
  const measuredImport={begin:data=>importJob.begin(data),append:async data=>{
    const batch=await importJob.append(data);italyFixtureBatchWrites+=batch.measuredWrites;return batch;
  },publish:run=>importJob.publish(run)};
  check((await runDailyItalyImport(rows,measuredImport,day)).published,'italy atomic publish');
  check(Number.isSafeInteger(italyFixtureBatchWrites)&&italyFixtureBatchWrites>=33&&italyFixtureBatchWrites<=107,'italy fixture write metric');
  const snapshotItaly=await italyReadSnapshot(env.DB_ITALIE,{lat:41.9,lon:12.5,dist:5});
  check(snapshotItaly.results.length===33&&snapshotItaly.snapshotDate===day,'italy snapshot');
  check((await importJob.begin({day,...manifest})).alreadyPublished,'italy daily gate');
  check(JSON.stringify((await env.RESTORE_STATS.prepare('SELECT * FROM usage_days ORDER BY uid').all()).results)===JSON.stringify(restoredStats),'Italy does not change restored stats');
  return {isolated: true, partialQuarantined: true, accountMigrated: true, alertVerifiedPaused: true, erasedRestored: false,
    sessionsRevoked: true, d1Reconciled: true, creditsPreserved: true, italyPublished:true, italyGuarded:true,italyStatsIsolated:true,
    italyFixtureBatchWrites};
}

export default {
  async fetch(request, env, ctx) {
    if (new URL(request.url).hostname !== 'localhost' || request.method !== 'POST') return new Response(null, {status: 404});
    return Response.json(await exercise(env, ctx, async () => (await ctx.exports.MigrationInventory.step()).complete,
      ctx.exports.MigrationReviews));
  },
};
