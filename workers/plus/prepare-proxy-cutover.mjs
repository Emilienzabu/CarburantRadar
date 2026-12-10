import {copyFile, mkdir, readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const [legacyPath, configPath, directory] = process.argv.slice(2);
if (!legacyPath || !configPath || !directory) {
  throw new Error('Usage: prepare-proxy-cutover.mjs legacy.mjs wrangler.json output-directory');
}
const output = resolve(directory);
const legacy = await readFile(legacyPath, 'utf8');
if (!/\b(?:async )?scheduled\s*\(/.test(legacy) || !/\bas default\b|\bexport default\b/.test(legacy)) {
  throw new Error('Expected the module export of the original proxy with its scheduled handler');
}
const config = JSON.parse(await readFile(configPath, 'utf8'));
await mkdir(output, {recursive: true});
await copyFile(legacyPath, resolve(output, 'legacy.mjs'));
const candidate = fileURLToPath(new URL('./src/proxy-candidate.mjs', import.meta.url));
const alerts = fileURLToPath(new URL('./src/alert-cutover.mjs', import.meta.url));
const entry = `import legacy from './legacy.mjs';
import candidate from ${JSON.stringify(candidate)};
import {runCutoverAlerts} from ${JSON.stringify(alerts)};
export {MigrationInventory, MigrationRegistry, MigrationSecureAccounts} from ${JSON.stringify(candidate)};
if (typeof legacy.scheduled !== 'function') throw new Error('Legacy cron unavailable');
export default {
  fetch: candidate.fetch,
  scheduled(event, env, ctx) {
    ctx.waitUntil(runCutoverAlerts(event, env, ctx, legacy.scheduled.bind(legacy)));
  },
};
`;
await writeFile(resolve(output, 'entry.mjs'), entry);
await writeFile(resolve(output, 'wrangler.json'), JSON.stringify({...config, main: 'entry.mjs'}, null, 2));
