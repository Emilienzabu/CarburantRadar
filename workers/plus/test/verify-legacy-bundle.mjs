import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {legacyProxyAdapter} from '../src/legacy-proxy-adapter.mjs';

// Pass the Cloudflare editor export locally. Its contents are never printed.
const source = await readFile(process.argv[2], 'utf8');
const module = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
const adapter = legacyProxyAdapter(module.default, {isAdmin: () => false, allowedOrigin: 'https://preview.example.test'});
const state = [];
const context = {waitUntil(task) { state.push(task); }};
const env = {DB_ITALIE: {
  async exec() {},
  prepare(query) {
    return {
      async first() { return {n: 1, dernier: Date.now()}; },
      bind() {
        assert.match(query, /FROM stations_it WHERE/);
        return {async all() { return {results: [{id: 'it-fixture', lat: 41.9, lon: 12.5, benzina_prix: 1.7}]}; }};
      },
    };
  },
}};
globalThis.caches = {default: {async match() { return null; }, async put() {}}};
globalThis.fetch = async input => {
  const url = new URL(input);
  if (url.hostname === 'data.economie.gouv.fr') return Response.json({results: [{id: 'fr-fixture'}]});
  assert.equal(url.hostname, 'sedeaplicaciones.minetur.gob.es');
  return Response.json({ListaEESSPrecio: [{IDEESS: 'es-fixture', Latitud: '40,4168', 'Longitud (WGS84)': '-3,7038'}]});
};
for (const [path, id] of [
  ['/?lat=48.85&lon=2.35', 'fr-fixture'], ['/es?lat=40.4168&lon=-3.7038', 'es-fixture'],
  ['/it?lat=41.9&lon=12.5', 'it-fixture'],
]) {
  const response = await adapter.fetch(new Request('https://preview.example.test' + path), env, context);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).results[0]?.id, id);
}
for (const path of ['/subscribe', '/unsubscribe', '/update-names', '/track', '/admin/users']) {
  const response = await adapter.fetch(new Request('https://preview.example.test' + path, {method: 'POST'}), env, context);
  assert.equal(response.status, 404);
}
await Promise.all(state);
console.log('Bundle historique fourni vérifié avec sources de prix simulées pour France, Espagne et Italie.');
