import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import service,{cycle,demandes,passage} from './worker.mjs';

const fichier = nom => readFileSync(new URL(nom,import.meta.url),'utf8');
const recu = fichier('../../muse-codex/pour-codex.md');
const reponse = fichier('../../muse-codex/pour-muse.md');
const question = 'Quelle accroche vidéo tester ?';
const lecture = (id='A', q=question)=> async()=>({sha:'abc',questions:[{id,question:q}]});
const vide = async()=>({sha:'xyz',questions:[]});
const doc = async()=> 'données publiques';

function setup() {
  const sql = new DatabaseSync(':memory:');
  sql.exec(fichier('schema.sql'));
  const direct = q => async()=>({meta:sql.prepare(q).run()});
  const DB = {prepare: q => ({run:direct(q),bind: (...args)=>({
    run: async()=>({meta:sql.prepare(q).run(...args)}),
    first: async()=>sql.prepare(q).get(...args)
  })})};
  let appels=0;
  const env = {DB, MODE:'brouillons',AI:{run:async()=>{appels++;return {response:'Suggestion de test'};}}};
  return {env,appels:()=>appels,ligne:()=>sql.prepare('SELECT * FROM brouillons').get()};
}

test('aucune route HTTP, simulation sans DB ni IA',async()=>{
  assert.equal(service.fetch,undefined);
  assert.equal(await cycle({},lecture()),'simulation');
  assert.equal(await cycle({},vide),'aucune demande');
});

test('historique réel et empreinte compatible avec Python',async()=>{
  const anciens = recu.split(/^## /m).slice(1,3).map(s=>'## '+s).join('');
  const retours = reponse.split(/^## /m).slice(1,3).map(s=>'## '+s).join('');
  assert.deepEqual(await demandes(anciens,retours),[]);
  assert.equal((await demandes(anciens,''))[1].id,'578dc24af54b9067b40f561b');
});

test('concurrence et quota par jour UTC',async()=>{
  const {env,appels} = setup();
  const jour = new Date('2026-12-23T09:00:00Z');
  await Promise.all(['A','A','B','C'].map(i=>cycle(env,lecture(i),doc,jour)));
  assert.equal(appels(),2);
  assert.equal(await cycle(env,lecture('C'),doc,new Date('2026-12-24T00:00:00Z')),'a_relire');
  assert.equal(appels(),3);
});

test('réponse pendant le calcul',async()=>{
  const {env,ligne} = setup();
  let n=0;
  assert.equal(await cycle(env,()=>n++ ? vide() : lecture()(),doc),'ignore');
  assert.equal(ligne().texte,null);
});

test('références sans IA et purge même sans nouveau message',async()=>{
  const {env,ligne,appels} = setup();
  delete env.AI;
  await cycle(env,lecture('A','Quelles références publiques ?'),doc,new Date('2026-01-01'));
  assert.match(ligne().texte,/references.md/);
  assert.equal(appels(),0);
  await cycle(env,vide,doc,new Date('2026-02-02'));
  assert.equal(ligne().texte,null);
  assert.equal(ligne().etat,'expire');
});

test('échec sans nouvel appel et sans texte stocké',async()=>{
  for (const valeur of ['https://exemple.fr','@compte','<script>','']) {
    const {env,ligne}=setup();
    env.AI.run=async()=>({response:valeur});
    await assert.rejects(cycle(env,lecture(),doc),/manuel/);
    assert.equal(ligne().texte,null);
    assert.equal(await cycle(env,lecture(),doc),'déjà traité');
  }
});

test('IA désactivée et mémoire trop longue',async()=>{
  const {env,appels}=setup();
  assert.equal(await cycle(env,lecture(),async()=>'x'.repeat(8000)),'contexte à vérifier');
  delete env.AI;
  assert.equal(await cycle(env,lecture(),doc),'IA inactive');
  assert.equal(appels(),0);
});

test('un brouillon existant ne masque pas une question suivante',async()=>{
  const {env,appels}=setup();
  await cycle(env,lecture('A'),doc);
  const deux = async()=>({sha:'abc',questions:[{id:'A',question},{id:'B',question}]});
  assert.equal(await cycle(env,deux,doc),'a_relire');
  assert.equal(await cycle(env,deux,doc),'déjà traité');
  assert.equal(appels(),2);
});

test('diagnostic privé à usage unique uniquement si la boîte est vide',async()=>{
  const {env,appels,ligne}=setup();
  await env.DB.prepare("INSERT INTO suivi(id,test_avant) VALUES(1,'2099-01-01')").run();
  assert.equal(await passage(env,vide,doc),'test privé · a_relire');
  assert.equal(ligne().id,'test-prive-v1');
  assert.equal(await passage(env,vide,doc),'aucune demande');
  assert.equal(appels(),1);
});

test('la priorité reste à Muse',async()=>{
  const {env,ligne}=setup();
  await env.DB.prepare("INSERT INTO suivi(id,test_avant) VALUES(1,'2099-01-01')").run();
  assert.equal(await passage(env,lecture(),doc),'a_relire');
  assert.equal(ligne().id,'A');
});

test('archivage réversible après réponse, sans recalcul',async()=>{
  const {env,appels,ligne}=setup();
  await passage(env,lecture(),doc);
  await assert.rejects(passage(env,async()=>{throw Error('réseau');},doc));
  assert.equal(ligne().etat,'a_relire');
  await passage(env,vide,doc);
  assert.equal(ligne().etat,'archive');
  await passage(env,lecture(),doc);
  assert.equal(ligne().etat,'a_relire');
  assert.equal(appels(),1);
});

test('une question trop longue laisse passer une demande valide',async()=>{
  const {env,appels,ligne}=setup();
  const boite=async()=>({sha:'abc',questions:[{id:'A',question:'a'.repeat(2001)},{id:'B',question}]});
  assert.equal(await cycle(env,boite,doc),'a_relire');
  assert.equal(ligne().id,'B');
  assert.equal(await cycle(env,boite,doc),'relecture nécessaire');
  assert.equal(appels(),1);
});

test('les références restent accessibles sans IA malgré une question en attente',async()=>{
  const {env,ligne}=setup();
  delete env.AI;
  const boite=async()=>({sha:'abc',questions:[{id:'A',question},{id:'B',question:'Lien du Reel ?'}]});
  assert.equal(await cycle(env,boite,doc),'a_relire');
  assert.equal(ligne().id,'B');
  assert.equal(await cycle(env,boite,doc),'IA inactive');
});

test('contexte trop lourd puis demande courte avec une seule lecture par document',async()=>{
  const {env,ligne}=setup();
  let lectures=0;
  const boite=async()=>({sha:'abc',questions:[{id:'A',question:'é'.repeat(1800)},{id:'B',question}]});
  assert.equal(await cycle(env,boite,async()=>{lectures++;return 'a'.repeat(3000)}),'a_relire');
  assert.equal(ligne().id,'B');
  assert.equal(lectures,2);
});

test('deux demandes du même sujet renvoient à leur ligne exacte sans changer leur identité',async()=>{
  const questions=await demandes(recu,'');
  const lignes=recu.split('\n');
  assert.equal(questions[0].sujet,questions[1].sujet);
  assert.notEqual(questions[0].debut,questions[1].debut);
  for (const q of questions.slice(0,2)) {
    assert.ok(lignes[q.debut-1].startsWith('## '+q.sujet+' — '));
    const {env,ligne}=setup();
    const sha='b'.repeat(40);
    await cycle(env,async()=>({sha,questions:[q]}),doc);
    assert.ok(ligne().texte.includes('/blob/'+sha+'/muse-codex/pour-codex.md?plain=1#L'+q.debut+'\n'));
    assert.equal(ligne().id,q.id);
  }
  assert.deepEqual((await demandes('\n'+recu,'')).map(q=>q.id),questions.map(q=>q.id));
});

test('une observation publique reste associée à sa seule question',async()=>{
  const questions=await demandes(recu.replace(/^Question ou proposition — Piste unique.*$/m,'Question ou proposition — Quel test effectuer ?'),'');
  const {env}=setup();
  let contexte;
  env.AI.run=async(_,input)=>{
    contexte=JSON.parse(input.messages[1].content);
    return {response:'Essai'};
  };
  await cycle(env,async()=>({sha:'abc',questions:[questions[1]]}),doc);
  assert.match(contexte.observationMuse,/astuce/);
  assert.equal(contexte.question,questions[1].question);
  assert.ok(!JSON.stringify(contexte).includes(questions[0].question));
});

test('exclure les coordonnées et préserver la question si le contexte est plein',async()=>{
  const message=valeur=>'## 2026-12-23-test — Vidéo\nDate et heure de Paris — 10 h\nAuteur — Muse\nConstat et source publique — '+valeur+'\nQuestion ou proposition — Quel test ?';
  const [prive]=await demandes(message('contact@example.org'),'');
  assert.equal(prive.constat,'');
  const questions=await demandes(message('é'.repeat(800)),'');
  const {env}=setup();
  let contexte;
  env.AI.run=async(_,input)=>{
    contexte=JSON.parse(input.messages[1].content);
    return {response:'Essai'};
  };
  await cycle(env,async()=>({sha:'abc',questions}),async()=>'x'.repeat(3500));
  assert.equal(contexte.observationMuse,undefined);
  assert.equal(contexte.question,'Quel test ?');
});

test('coordonnées dans la question bloquées avant lecture des documents et réservation',async()=>{
  for (const q of ['contact＠example.org','06 00 00 00 00','+33 (0)6.00.00.00.00','https://example.org']) {
    const {env,appels,ligne}=setup();
    assert.equal(await cycle(env,lecture('A',q),async()=>assert.fail()),'relecture nécessaire');
    assert.equal(appels(),0);
    assert.equal(ligne(),undefined);
  }
});

test('refuser les réponses interrompues ou contenant un téléphone',async()=>{
  for (const r of [{finish_reason:'length'},{status:'incomplete'},{choices:[{finish_reason:'content_filter'}]},{response:'06-00-00-00-00'}]) {
    const {env,ligne}=setup();
    env.AI.run=async()=>({response:'Proposition',...r});
    await assert.rejects(cycle(env,lecture(),doc),/manuel/);
    assert.equal(ligne().texte,null);
  }
});

test('les quantités, prix et délais restent acceptés',async()=>{
  const {env}=setup();
  env.AI.run=async()=>({choices:[{finish_reason:'stop',message:{content:'Comparer à 48 h et à 7 jours.'}}]});
  assert.equal(await cycle(env,lecture('A','20,50 € sur 50 L ou 4,10 € sur 10 L ?'),doc),'a_relire');
});

test('un identifiant Instagram public ne sélectionne que le reçu correspondant',async()=>{
  const {env,appels,ligne}=setup();
  const refs=fichier('../../muse-codex/references.md');
  const q=lecture('A','Référence publique du média Instagram 17930510394446885 ?');
  assert.equal(await cycle(env,q,async()=>refs),'a_relire');
  assert.match(ligne().texte,/17930510394446885/);
  assert.doesNotMatch(ligne().texte,/youtube/);
  assert.equal(appels(),0);
});

test('référence inconnue, ambiguë ou accompagnée de coordonnées sans réservation',async()=>{
  const {env,appels,ligne}=setup();
  const refs=fichier('../../muse-codex/references.md');
  const q='Lien du Reel 17930510394446885';
  for(const [question,page] of [[q,''],[q,refs+'\n'+refs],[q+' contact@example.org',refs],[q+' 06 00 00 00 00',refs]]) {
    assert.match(await cycle(env,lecture('A',question),async()=>page),/vérifier|nécessaire/);
  }
  assert.equal(ligne(),undefined);
  assert.equal(appels(),0);
});

test('ignorer les suivis sans question',async()=>{
  const suivi='## 2026-12-23-test — Point\nDate et heure de Paris — 10 h\nAuteur — Muse\nQuestion ou proposition — ';
  for(const fin of ['Mesure demain.', 'Quel bilan ? Aucune question immédiate.'])
    assert.deepEqual(await demandes(suivi+fin,''),[]);
});
test('incident temporaire puis succès, arrêt immédiat sur refus',async()=>{
  const {lire}=await import('./worker.mjs');
  let n=0;
  assert.equal(await lire('document',async()=>++n===1?new Response('',{status:503}):new Response('ok')),'ok');
  await assert.rejects(lire('document',async()=>{n++;return new Response('',{status:403})}),/403/);
  assert.equal(n,3);
});

test('Git public distingue main des branches voisines sans appeler l’API',async()=>{
  const {revision}=await import('./worker.mjs');
  const sha='b'.repeat(40);
  const refs='001e# service=git-upload-pack\n00000048'+'a'.repeat(40)+' HEAD\n003d'+sha+' refs/heads/main\n0041'+'c'.repeat(40)+' refs/heads/main-dev\n0000';
  assert.deepEqual(await revision(async url=>{
    assert.match(url,/info\/refs/);
    return new Response(refs);
  }),{sha,source:'Git'});
});

test('Git indisponible ou incomplet, passage sur API et échec fermé si double refus',async()=>{
  const {revision}=await import('./worker.mjs');
  const sha='a'.repeat(40);
  for (const git of [new Response(null,{status:403}),new Response('réponse incomplète')]) {
    const result=await revision(async url=>url.includes('api.github.com')?Response.json({object:{sha}}):git);
    assert.equal(result.sha,sha);
    assert.match(result.source,/^API après/);
  }
  await assert.rejects(revision(async()=>new Response(null,{status:403})),/Git 403 .*API 403/);
});

test('une correction du titre respecte la clé produite par Python',async()=>{
  const sujet='## 2026-12-23-test-01 — Titre corrigé\nDate et heure de Paris — 23 décembre 2026, 09 h 12\n';
  const msg=sujet+'Auteur — Muse\nQuestion ou proposition — Quel   TEST vidéo?';
  const rep=sujet+'Auteur — Relais documentaire CarburantRadar\n<!-- muse:ancien -->\n<!-- question:99de7a376ca3eda6b8f1442d -->';
  assert.deepEqual(await demandes(msg,rep),[]);
  assert.equal((await demandes(msg.replace('vidéo','audio'),rep)).length,1);
});

test('historique limité aux 168 derniers résultats, sans phase intermédiaire ni données brutes',async()=>{
  const {env}=setup();
  const db=env.DB;
  await passage(env,vide,doc);
  await assert.rejects(passage(env,async()=>{throw Error('contenu privé');},doc));
  const bilan=()=>db.prepare('SELECT count(*) AS n,group_concat(statut) AS etats FROM passages').bind().first();
  assert.equal((await bilan()).etats,'aucune demande,erreur de lecture');
  for(let i=0;i<167;i++) await db.prepare("UPDATE suivi SET statut='aucune demande' WHERE id=1").run();
  const {n,etats}=await bilan();
  assert.equal(n,168);
  assert.ok(etats.startsWith('erreur de lecture,'));
});
