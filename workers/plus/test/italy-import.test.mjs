import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {ItalyImport,italyManifest,italyReadSnapshot,runDailyItalyImport,ITALY_BATCH_SIZE} from '../src/italy-import.mjs';
import {parseItalianFiles,analyseItalianFiles,expectedItalianSourceDay} from '../src/italy-daily-node.mjs';

function mockD1(){
  const db=new DatabaseSync(':memory:');let failure=false;
  const wrap={
    prepare(sql){
      function bound(args){return {run:async()=>{
        const r=db.prepare(sql).run(...args);
        return {meta:{changes:r.changes,rows_written:r.changes*(sql.includes('italy_stations_snapshot(')?2:1)}};
      },first:async()=>db.prepare(sql).get(...args),all:async()=>({results:db.prepare(sql).all(...args)})};}
      return {...bound([]),bind:(...args)=>bound(args)};
    },
    async batch(statements){
      db.exec('BEGIN');
      try{
        const result=[];
        for(let i=0;i<statements.length;i++){
          result.push(await statements[i].run());
          if(failure&&i===0){failure=false;throw new Error('fixture interruption in batch');}
        }
        db.exec('COMMIT');return result;
      }catch(e){db.exec('ROLLBACK');throw e;}
    },
    fail(){failure=true;},db,
  };
  return wrap;
}
const row=(id,price=1.7)=>({id:String(id),gestore:'Test',bandiera:'Fixture',adresse:'Via Test',ville:'Roma',provincia:'RM',
  lat:41.9,lon:12.5,benzina_prix:price,gasolio_prix:null,gpl_prix:null,metano_prix:null});
const rows=(n,price=1.7)=>Array.from({length:n},(_,i)=>row(i+1,price));
test('import italien atomique : reprise, doublons, concurrence et publication quotidienne',async()=>{
  const db=mockD1();let now=Date.parse('2026-12-03T12:00:00Z');
  const importJob=new ItalyImport(db,{now:()=>now,minCount:1,maxBudget:2000});
  await importJob.initialize();
  const day='2026-12-03',data=rows(33),manifest=await italyManifest(data);
  const started=await importJob.begin({day,...manifest});
  assert.deepEqual(await importJob.begin({day,...manifest}),started);
  await assert.rejects(importJob.begin({day,count:33,digest:'a'.repeat(64)}),/Another/);
  await assert.rejects(importJob.publish(started.run),/Incomplete/);
  await assert.rejects(italyReadSnapshot(db,{lat:41.9,lon:12.5,dist:5},now),/unavailable/);
  const first={run:started.run,offset:0,rows:data.slice(0,ITALY_BATCH_SIZE)};
  const batch=await importJob.append(first);assert.equal(batch.next,32);
  assert.equal((await importJob.append(first)).replayed,true);
  db.fail();
  await assert.rejects(importJob.append({run:started.run,offset:32,rows:data.slice(32)}),/interruption/);
  assert.equal((await importJob.state()).next_offset,32);
  const resumed=await runDailyItalyImport(data,importJob,day);assert.equal(resumed.published,true);
  assert.equal((await importJob.begin({day,...manifest})).alreadyPublished,true);
  assert.equal((await italyReadSnapshot(db,{lat:41.9,lon:12.5,dist:5},now)).results.length,33);
  now+=86400000;
  const next=rows(34,1.9),nextManifest=await italyManifest(next);
  const stage=await importJob.begin({day:'2026-12-04',...nextManifest});
  await importJob.append({run:stage.run,offset:0,rows:next.slice(0,32)});
  const old=await italyReadSnapshot(db,{lat:41.9,lon:12.5,dist:5},now);
  assert.equal(old.snapshotDate,day);assert.equal(old.results[0].benzina_prix,1.7);
  await runDailyItalyImport(next,importJob,'2026-12-04');
  const current=await italyReadSnapshot(db,{lat:41.9,lon:12.5,dist:5},now);
  assert.equal(current.snapshotDate,'2026-12-04');assert.equal(current.results.length,34);
  assert.equal(current.results[0].benzina_prix,1.9);
  await assert.rejects(italyReadSnapshot(db,{lat:41.9,lon:12.5,dist:5},now+3*86400000),/stale/);
});
test('quota italien persistant, lot désordonné et empreinte incomplète bloquent la publication',async()=>{
  const db=mockD1(); const now=Date.parse('2026-12-03T12:00:00Z');
  const job=new ItalyImport(db,{now:()=>now,minCount:1,maxBudget:32});await job.initialize();
  const day='2026-12-03';
  await assert.rejects(job.begin({day,...await italyManifest(rows(32))}),/budget/);
  const data=rows(3),manifest=await italyManifest(data),begin=await job.begin({day,...manifest});
  await assert.rejects(job.append({run:begin.run,offset:0,rows:[data[1],data[0],data[2]]}),/unordered/);
  db.fail();await assert.rejects(job.append({run:begin.run,offset:0,rows:data}),/interruption/);
  db.fail();await assert.rejects(job.append({run:begin.run,offset:0,rows:data}),/interruption/);
  await assert.rejects(job.append({run:begin.run,offset:0,rows:data}),/budget/);
  await assert.rejects(job.publish(begin.run),/Incomplete/);
});
test('CSV italien fictif : validation des dates, préférence self-service, couverture et format',()=>{
  const headers='idImpianto|Gestore|Bandiera|Tipo Impianto|Nome Impianto|Indirizzo|Comune|Provincia|Latitudine|Longitudine';
  const priceHeader='idImpianto|descCarburante|prezzo|isSelf|dtComu';
  const date='02/12/2026 08:00:00';
  const stations='Estrazione del 2026-12-02\n'+headers+'\n1|A|B|strada|x|"Via | Test"|Roma|RM|41.9|12.5\n2|C "literal|D|strada|x|Via Due|Roma|RM|41.91|12.5';
  const prices='Estrazione del 2026-12-02\n'+priceHeader+'\n1|Benzina|1.80|0|'+date+'\n1|Benzina|1,70|1|'+date+'\n2|Gasolio|1.60|1|'+date;
  const parsed=parseItalianFiles(stations,prices,{day:'2026-12-02',minStations:1});
  assert.equal(parsed.length,2);assert.equal(parsed[0].benzina_prix,1.7);assert.equal(parsed[0].adresse,'Via | Test');
  assert.equal(parsed[1].gestore,'C "literal');
  assert.throws(()=>parseItalianFiles(stations,prices,{day:'2026-12-03',minStations:1}),/date/);
  assert.throws(()=>parseItalianFiles(stations,prices.split('\n').slice(0,3).join('\n'),{day:'2026-12-02',minStations:1}),/coverage/);
  assert.throws(()=>parseItalianFiles(stations.replace(headers,'wrong|columns'),prices,{day:'2026-12-02',minStations:1}),/columns/);
  const many='Estrazione del 2026-12-02\n'+headers+'\n'+Array.from({length:100},(_,i)=>(i+1)+'|A|B|strada|x|Via Test|Roma|RM|41.9|12.5').join('\n')+'\n101|A|B|strada|x|Via|ambiguous|Roma|RM|41.9|12.5';
  const manyPrices='Estrazione del 2026-12-02\n'+priceHeader+'\n'+Array.from({length:100},(_,i)=>(i+1)+'|Benzina|1.70|1|'+date).join('\n');
  const {report}=analyseItalianFiles(many,manyPrices,{day:'2026-12-02',minStations:1});
  assert.equal(report.malformedStations,1);assert.equal(report.stationsWithPrices,100);
});
test('la date MIMIT est distincte du jour UTC de quota et ne peut pas régresser',async()=>{
  let now=Date.parse('2026-12-03T09:15:00Z');
  assert.equal(expectedItalianSourceDay(now),'2026-12-02');
  assert.equal(expectedItalianSourceDay(Date.parse('2026-07-02T22:30:00Z')),'2026-07-02');
  const db=mockD1(),job=new ItalyImport(db,{now:()=>now,minCount:1});await job.initialize();
  const data=rows(2),manifest=await italyManifest(data);
  await assert.rejects(job.begin({day:'2026-12-03',sourceDay:'2026-12-01',...manifest}),/date/);
  await runDailyItalyImport(data,job,'2026-12-03','2026-12-02');
  assert.equal((await job.state()).published_day,'2026-12-02');
  assert.equal((await job.state()).published_job_day,'2026-12-03');
  assert.equal((await job.state()).budget_day,'2026-12-03');
  assert.equal((await italyReadSnapshot(db,{lat:41.9,lon:12.5,dist:5},now)).snapshotDate,'2026-12-02');
  await assert.rejects(job.begin({day:'2026-12-03',sourceDay:'2026-12-03',...manifest}),/Daily/);
  now+=86400000;
  await runDailyItalyImport(data,job,'2026-12-04','2026-12-03');
  assert.equal((await job.state()).published_day,'2026-12-03');
});
