import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {remoteRehearsalConfig} from '../prepare-remote-rehearsal.mjs';
const load=async()=>JSON.parse(await readFile(new URL('./remote-manifest.fixture.json',import.meta.url),'utf8'));
test('la recette distante refuse les six ressources historiques, les doublons et un hôte hors recette',async()=>{
  const valid=await load(),config=remoteRehearsalConfig(valid);
  assert.equal(config.name,'carburant-migration-recette2');assert.equal(config.kv_namespaces.length,6);assert.equal(config.d1_databases.length,3);
  assert.equal(config.vars.REHEARSAL_FIXTURE_ONLY,'1');
  assert.equal(Object.keys(config.vars).some(k=>/STRIPE|BREVO|AD|PUSH/.test(k)),false);
  const old=await load();old.kv.LEGACY_USERS.id='f7b2167736614068aa6c5dfe69423778';
  assert.throws(()=>remoteRehearsalConfig(old),/isolated/);
  const duplicate=await load();duplicate.d1.RESTORE_STATS.id=duplicate.d1.DB_STATS.id;
  assert.throws(()=>remoteRehearsalConfig(duplicate),/isolated/);
  const production=await load();production.kv.LEGACY_USERS.name='carburant_users';
  assert.throws(()=>remoteRehearsalConfig(production),/isolated/);
  const wrong=await load();wrong.host='carburant-proxy.example.workers.dev';
  assert.throws(()=>remoteRehearsalConfig(wrong),/hostname/);
});
