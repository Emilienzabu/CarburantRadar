import {test} from 'node:test';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {releves} from './worker.mjs';
const {Miniflare} = createRequire(import.meta.url)('miniflare');
const read = path => readFileSync(new URL(path,import.meta.url),'utf8');
const sha='a'.repeat(40);
const refs=read('../../muse-codex/references.md').split('\n').filter(l=>l.includes('<!-- 2026-12-23:matin/')).join('\n');

test('refuse les liens modifiés et les identifiants contradictoires',()=>{
  assert.match(releves(refs,sha),/youtube.com/);
  assert.doesNotMatch(releves(refs.replace('www.youtube.com','evil.example').replace('média 1','média 2'),sha),/evil|média|shorts/);
});

test('deux déclenchements planifiés, un seul brouillon D1, zéro appel externe',async t=>{
  const base='https://raw.githubusercontent.com/Emilienzabu/CarburantRadar/'+sha+'/muse-codex/';
  const fixtures=new Map([
    ['https://api.github.com/repos/Emilienzabu/CarburantRadar/git/ref/heads/main',JSON.stringify({object:{sha}})],
    [base+'pour-codex.md','# Pour Codex\n## 2026-12-23-test — Vidéo\nDate et heure de Paris — 10 h\nAuteur — Muse\nQuestion ou proposition — Quelles références publiques ?'],
    [base+'pour-muse.md','# Pour Muse'],
    [base+'references.md',refs]
  ]);
  let lectures=0;
  const mf=new Miniflare({workers:[{name:'muse',modules:true,script:read('worker.mjs'),compatibilityDate:'2026-01-01',
    d1Databases:['DB'],bindings:{MODE:'brouillons'},outboundService:async r=>{
      if(!fixtures.has(r.url)||r.method!=='GET')return new Response(null,{status:403});
      if(r.url.endsWith('references.md'))lectures++;
      return new Response(fixtures.get(r.url));
    }}]});
  t.after(()=>mf.dispose());
  const db=await mf.getD1Database('DB');
  await db.exec(read('schema.sql').trim().replaceAll('\n',' ').replaceAll('; CREATE',';\nCREATE'));
  const worker=await mf.getWorker('muse');
  assert.equal((await worker.scheduled()).outcome,'ok');
  assert.equal((await worker.scheduled()).outcome,'ok');
  const {results}=await db.prepare('SELECT * FROM brouillons').all();
  assert.equal(results.length,1);
  assert.equal(results[0].etat,'a_relire');
  assert.match(results[0].texte,/Instagram · média/);
  assert.equal(results[0].revision,sha);
  assert.equal(lectures,1);
  const journal=await db.prepare('SELECT statut FROM passages ORDER BY id').all();
  assert.deepEqual(journal.results.map(r=>r.statut),['a_relire · API après Git 403','déjà traité · API après Git 403']);
});
