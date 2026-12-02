import assert from 'node:assert/strict';
import {test} from 'node:test';
import {sealKvBackup, restoreKvBackup} from '../src/kv-backup.mjs';
import {legacyProxyAdapter} from '../src/legacy-proxy-adapter.mjs';

function namespace(entries = []) {
  const data = new Map(entries);
  return {
    data,
    async list() {
      return {keys: [...data].map(([name, entry]) => ({name, expiration: entry.expiration})), list_complete: true};
    },
    async getWithMetadata(name) {
      const {value, metadata} = data.get(name);
      return {value: new TextEncoder().encode(value).buffer, metadata};
    },
    async put(name, value, options) { data.set(name, {value: new TextDecoder().decode(value), ...options}); },
    async delete(name) { data.delete(name); },
  };
}

test('la sauvegarde chiffrée conserve les métadonnées et écarte les données effacées et les anciennes sessions', async () => {
  const now = 1796000000000;
  const expiration = now / 1000 + 300;
  const key = crypto.getRandomValues(new Uint8Array(32));
  const profile = {value: '{"prefs":{"vehicle":"fixture"}}', expiration, metadata: {region: 'test'}};
  const source = {
    USERS: namespace([['user:keep@example.invalid', profile], ['user:erased@example.invalid', profile],
      ['session:old', {value: 'keep@example.invalid'}], ['user:expired@example.invalid', {...profile, expiration: now / 1000}]]),
    SUBS: namespace([['sub_123_a', profile], ['sub_124_b', profile]]),
  };
  const archive = await sealKvBackup(source, key, now, 86400000);
  assert.doesNotMatch(JSON.stringify(archive), /example\.invalid|fixture/);
  const target = {USERS: namespace(), SUBS: namespace()};
  const registry = {hasAccount: async email => email === 'erased@example.invalid', hasPushKey: async id => id === 'sub_124_b'};
  await assert.rejects(restoreKvBackup(archive, crypto.getRandomValues(new Uint8Array(32)), target, registry, now));
  await assert.rejects(restoreKvBackup(archive, key, target, registry, now + 86400000), /expired/);
  assert.deepEqual(await restoreKvBackup(archive, key, target, registry, now), {accounts: 1, subscriptions: 1});
  assert.deepEqual([...target.USERS.data], [['user:keep@example.invalid', profile]]);
  assert.deepEqual([...target.SUBS.data], [['sub_123_a', profile]]);
  await assert.rejects(restoreKvBackup(archive, key, target, registry, now), /empty targets/);
});

test('un effacement enregistré pendant une restauration isolée est rejoué avant sa validation', async () => {
  const now = 1796000000000, key = crypto.getRandomValues(new Uint8Array(32));
  const email = 'late@example.invalid';
  const source = {USERS: namespace([['user:' + email, {value: '{}'}]]), SUBS: namespace()};
  const archive = await sealKvBackup(source, key, now, 86400000);
  const target = {USERS: namespace(), SUBS: namespace()};
  let erased = false;
  const put = target.USERS.put;
  target.USERS.put = async (...args) => { await put(...args); erased = true; };
  const registry = {hasAccount: async value => value === email && erased, hasPushKey: async () => false};
  assert.deepEqual(await restoreKvBackup(archive, key, target, registry, now), {accounts: 0, subscriptions: 0});
  assert.equal(target.USERS.data.size, 0);
});

test('la répétition conserve les trois routes de prix et isole les anciennes écritures', async () => {
  const calls = [];
  const fallback = {fetch(request) {
    calls.push(new URL(request.url).pathname);
    return Response.json({results: []});
  }};
  const adapter = legacyProxyAdapter(fallback, {isAdmin: () => false, allowedOrigin: 'https://preview.example.test'});
  const fetch = (path, options) => adapter.fetch(new Request('https://proxy.example.test' + path, options), {}, {});
  for (const path of ['/', '/es', '/it']) assert.equal((await fetch(path)).status, 200);
  assert.equal((await fetch('/login', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: '{}'})).status, 503);
  assert.equal((await fetch('/subscribe', {method: 'POST'})).status, 404);
  assert.equal((await fetch('/track', {method: 'POST'})).status, 404);
  assert.equal((await fetch('/plus/status', {method: 'POST', headers: {Origin: 'https://other.example.test'}})).status, 403);
  assert.deepEqual(calls, ['/', '/es', '/it']);
});
