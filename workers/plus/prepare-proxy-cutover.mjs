import {copyFile, mkdir, readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const [legacyPath, configPath, directory, mode] = process.argv.slice(2);
if (!legacyPath || !configPath || !directory || (mode !== undefined && mode !== '--freeze')) {
  throw new Error('Usage: prepare-proxy-cutover.mjs legacy.mjs wrangler.json output-directory [--freeze]');
}
const output = resolve(directory);
const legacy = await readFile(legacyPath, 'utf8');
if (!/\b(?:async )?scheduled\s*\(/.test(legacy) || !/\bas default\b|\bexport default\b/.test(legacy)) {
  throw new Error('Expected the module export of the original proxy with its scheduled handler');
}
const config = JSON.parse(await readFile(configPath, 'utf8'));
if (mode === '--freeze' && !['USERS', 'SUBS'].every(name =>
  config.kv_namespaces?.some(namespace => namespace.binding === name))) {
  throw new Error('The freeze configuration must preserve the original USERS and SUBS bindings');
}
await mkdir(output, {recursive: true});
await copyFile(legacyPath, resolve(output, 'legacy.mjs'));
const candidate = fileURLToPath(new URL('./src/proxy-candidate.mjs', import.meta.url));
const alerts = fileURLToPath(new URL('./src/alert-cutover.mjs', import.meta.url));
const activity = fileURLToPath(new URL('./src/admin-activity.mjs', import.meta.url));
const freeze = `import legacy from './legacy.mjs';
const readMethods = new Set(['GET', 'HEAD', 'OPTIONS']);
export default {
  fetch(request, env, ctx) {
    if (readMethods.has(request.method)) return legacy.fetch(request, env, ctx);
    return Response.json({error: 'maintenance'}, {status: 503, headers: {
      'Access-Control-Allow-Origin': 'https://carburantradar.fr',
      'Cache-Control': 'no-store',
      'Retry-After': '60',
    }});
  },
  scheduled() {},
};
`;
const entry = mode === '--freeze' ? freeze : `import legacy from './legacy.mjs';
import candidate from ${JSON.stringify(candidate)};
import {runCutoverAlerts} from ${JSON.stringify(alerts)};
import {activityRetentionStart} from ${JSON.stringify(activity)};
export {MigrationInventory, MigrationRegistry, MigrationReviews, MigrationSecureAccounts} from ${JSON.stringify(candidate)};
if (typeof legacy.scheduled !== 'function') throw new Error('Legacy cron unavailable');
export default {
  fetch: candidate.fetch,
  scheduled(event, env, ctx) {
    ctx.waitUntil(runCutoverAlerts(event, env, ctx, legacy.scheduled.bind(legacy)));
    if (env.ADMIN_ACTIVITY === '1') {
      const history = env.ADMIN_ACTIVITY_HISTORY === '1';
      const oldest = activityRetentionStart(event.scheduledTime, history);
      ctx.waitUntil(env.DB_STATS.prepare('UPDATE admin_activity SET email = NULL WHERE jour < ?1 AND email IS NOT NULL')
        .bind(oldest).run());
      if (history) ctx.waitUntil(env.DB_STATS.prepare('DELETE FROM admin_account_days WHERE jour < ?1').bind(oldest).run());
    }
  },
};
`;
await writeFile(resolve(output, 'entry.mjs'), entry);
await writeFile(resolve(output, 'wrangler.json'), JSON.stringify({...config, main: 'entry.mjs'}, null, 2));
