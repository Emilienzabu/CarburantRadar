import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {choix} from './conseil.mjs';

function contexte(response='rythme duree'){
  const db=new DatabaseSync(':memory:');
  const sql={exec(query,...args){
    const statement=db.prepare(query);
    if(query.startsWith('SELECT')) return {toArray:()=>statement.all(...args)};
    return {rowsWritten:statement.run(...args).changes};
  }};
  let appels=0;
  return {sql, AI:{async run(){appels++; return {response}}}, appels:()=>appels};
}
const lire=id=>async()=>({questions:[{id,question:'Quel montage vidéo choisir ?'}]});

test('réservation unique, réponse mémorisée et plafond journalier',async()=>{
  const env=contexte();
  const appel=id=>choix(env,id,lire(id));
  await Promise.all([appel('a'),appel('a')]);
  assert.equal(await appel('a'),'rythme duree');
  assert.equal(env.appels(),1);
  assert.equal(await appel('b'),'rythme duree');
  assert.equal(await appel('c'),null);
  assert.equal(env.appels(),2);
  env.sql.exec("UPDATE conseils SET jour=date('now','-1 day')");
  assert.equal(await appel('c'),'rythme duree');
  assert.equal(env.appels(),3);
});

test('aucune divulgation du texte libre et aucun appel pour un autre identifiant',async()=>{
  const env=contexte('rythme duree texte inattendu');
  assert.equal(await choix(env,'x',lire('y')),null);
  assert.equal(env.appels(),0);
  assert.equal(await choix(env,'x',lire('x')),null);
  assert.equal(await choix(env,'x',lire('x')),null);
  assert.equal(env.appels(),1);
});

test('panne IA puis reprise sans dépasser deux appels par jour',async()=>{
  const env=contexte();
  const run=env.AI.run;
  let essais=0;
  env.AI.run=async(...args)=>{
    essais++;
    if(essais===1) throw new Error('indisponible');
    return run(...args);
  };
  const appel=id=>choix(env,id,lire(id));
  await assert.rejects(appel('a'),/indisponible/);
  assert.equal(await appel('a'),'rythme duree');
  assert.equal(await appel('a'),'rythme duree');
  assert.equal(await appel('b'),null);
  assert.equal(essais,2);
});

test('diagnostic sans texte libre et sans appel supplémentaire',async()=>{
  for(const [response,motifs] of [['STOP',['refus','refus']],['texte libre',['format','format']],['ville duree',['ia','cache']]]){
    const env=contexte(response), traces=[];
    const appel=id=>choix(env,id,lire(id),m=>traces.push(m));
    await appel('a'); await appel('a');
    assert.deepEqual(traces,motifs);
    assert.equal(env.appels(),1);
    await appel('b'); await appel('c');
    assert.equal(traces.at(-1),'quota');
    assert.equal(env.appels(),2);
  }
});

test('deux sujets ouverts, seul le dernier distinct est admissible',async()=>{
  const env=contexte();
  const questions=['a','b'].map(id=>({id,sujet:id,question:'Quel montage vidéo ?'}));
  const appel=id=>choix(env,id,async()=>({questions}));
  assert.equal(await appel('a'),null);
  questions[0].sujet='b';
  assert.equal(await appel('b'),null);
  assert.equal(env.appels(),0);
  questions[0].sujet='a';
  assert.equal(await appel('b'),'rythme duree');
  assert.equal(env.appels(),1);
});

test('lecture du texte final uniquement, rejet des sorties tronquées ou ambiguës',async()=>{
  const message=text=>({type:'message',role:'assistant',content:[{type:'output_text',text}]});
  const analyse={type:'reasoning',text:'prix duree'};
  for(const [rep,attendu] of [
    [{choices:[{finish_reason:'stop',message:{content:'debut abandon'}}]},'debut abandon'],
    [{output:[analyse,message('ville duree')]},'ville duree'],
    [{output_text:'debut duree'},'debut duree'],
    [{output:[analyse]},null],
    [{output:[message('ville duree'),message('prix abandon')]},null],
    [{response:'ville duree',finish_reason:'length'},null],
    [{status:'incomplete',output:[message('prix abandon')]},null]
  ]){
    const env=contexte();
    env.AI.run=async()=>rep;
    assert.equal(await choix(env,'a',lire('a')),attendu);
  }
});

test('reprise de la veille malgré une question du jour',async()=>{
  const env=contexte();
  const jour=n=>new Date(Date.now()-n*86400000).toISOString().slice(0,10);
  const questions=[2,1,0].map(n=>({id:String(n),sujet:jour(n)+'-test-01',question:'Quel montage vidéo ?'}));
  const appel=id=>choix(env,id,async()=>({questions}));
  assert.equal(await appel('2'),null);
  assert.equal(await appel('1'),'rythme duree');
  assert.equal(env.appels(),1);
});
