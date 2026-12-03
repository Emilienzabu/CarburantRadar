import {sealKvBackup, restoreKvBackup} from '../src/kv-backup.mjs';
import {eraseLegacyAccount} from '../src/legacy-accounts.mjs';

// This Worker is only started by CI using wrangler dev --local with fresh state.
export async function runMigrationFixtures(env) {
    for (const binding of [env.SOURCE_USERS, env.SOURCE_SUBS, env.RESTORE_USERS, env.RESTORE_SUBS]) {
      const {keys, list_complete} = await binding.list({limit: 1});
      if (keys.length || !list_complete) throw new Error('KV fixture must be empty');
    }
    for (const db of [env.FIXTURE_STATS, env.RESTORE_STATS]) {
      const tables = await db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT IN ('_cf_KV', 'd1_migrations')").all();
      if (tables.results.length) throw new Error('D1 fixture must be empty');
    }
    const now = Date.now();
    const expiration = Math.floor(now / 1000) + 600;
    const kept = 'keep@example.invalid';
    const erased = 'erase@example.invalid';
    const session = 'session:' + 'a'.repeat(43);
    const source = {USERS: env.SOURCE_USERS, SUBS: env.SOURCE_SUBS};
    const target = {USERS: env.RESTORE_USERS, SUBS: env.RESTORE_SUBS};
    await source.USERS.put('user:' + kept, '{"prefs":{"vehicle":"fixture"}}', {metadata: {fixture: true}, expiration});
    await source.USERS.put('user:' + erased, '{}');
    await source.USERS.put(session, erased, {expiration});
    await source.SUBS.put('sub_123_a', '{}');
    await source.SUBS.put('sub_123_b', '{}');
    const key = crypto.getRandomValues(new Uint8Array(32));
    const archive = await sealKvBackup(source, key, now, 86400000);
    const stats = env.FIXTURE_STATS;
    await stats.prepare('CREATE TABLE usage_days (email TEXT)').run();
    for (const email of [kept, erased]) await stats.prepare('INSERT INTO usage_days VALUES (?)').bind(email).run();
    const snapshot = await stats.prepare('SELECT email FROM usage_days').all();
    await eraseLegacyAccount({users: source.USERS, subscriptions: source.SUBS, stats}, {
      email: erased, sessionKeys: [session], pushKeys: ['sub_123_a'],
    });
    const reserved=new Set();
    const restored = await restoreKvBackup(archive, key, target, {
      hasAccount: async email => email === erased,
      hasPushKey: async id => id === 'sub_123_a',
      // CI-only mock; real migration always uses the independent durable registry.
      reserveRestoreTargets: async ids=>{
        if(ids.some(id=>reserved.has(id)))return false;
        for(const id of ids)reserved.add(id);
        return true;
      },
    }, now,{USERS:'3'.repeat(32),SUBS:'4'.repeat(32)});
    const keptProfile = await target.USERS.getWithMetadata('user:' + kept, {type: 'json'});
    const keptKey = (await target.USERS.list()).keys[0];
    const remaining = await stats.prepare('SELECT email FROM usage_days').all();
    const restoreStats = env.RESTORE_STATS;
    await restoreStats.prepare('CREATE TABLE usage_days (email TEXT)').run();
    for (const row of snapshot.results) await restoreStats.prepare('INSERT INTO usage_days VALUES (?)').bind(row.email).run();
    await eraseLegacyAccount({users: target.USERS, subscriptions: target.SUBS, stats: restoreStats}, {
      email: erased, sessionKeys: [session], pushKeys: ['sub_123_a'],
    });
    const restoredRows = await restoreStats.prepare('SELECT email FROM usage_days').all();
    return {
      restored,
      kept: keptProfile.value?.prefs?.vehicle === 'fixture' && keptProfile.metadata?.fixture === true && keptKey?.expiration === expiration,
      erased: await target.USERS.get('user:' + erased) === null && await source.USERS.get('user:' + erased) === null,
      sessionRevoked: await target.USERS.get(session) === null && await source.USERS.get(session) === null,
      pushIsolated: await target.SUBS.get('sub_123_a') === null && await target.SUBS.get('sub_123_b') === '{}',
      statsIsolated: [remaining, restoredRows].every(query => query.results.length === 1 && query.results[0].email === kept),
    };
}

export default {
  async fetch(request, env) {
    if (new URL(request.url).hostname !== 'localhost' || request.method !== 'POST') {
      return new Response(null, {status: 404});
    }
    return Response.json(await runMigrationFixtures(env));
  },
};
