import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {analyseItalianFiles} from './src/italy-daily-node.mjs';
import {ItalyImport,runDailyItalyImport,italyBudgetEstimate,italyReadSnapshot} from './src/italy-import.mjs';

// This utility reads two local public CSV copies and uses only in-memory
// SQLite. It has no Cloudflare client, URL, credentials or network path.
const [stationsPath,pricesPath,sourceDay]=process.argv.slice(2);
if(!stationsPath||!pricesPath||!/^\d{4}-\d{2}-\d{2}$/.test(sourceDay||''))throw new Error('Usage: node audit-italy-local.mjs <stations.csv> <prices.csv> <extraction-day>');
const raw=await Promise.all([stationsPath,pricesPath].map(path=>readFile(path)));
const started=performance.now();
const decoder=new TextDecoder('utf-8',{fatal:true});
const {rows,report}=analyseItalianFiles(decoder.decode(raw[0]),decoder.decode(raw[1]),{day:sourceDay});
const parseMs=Math.round(performance.now()-started);
const db=new DatabaseSync(':memory:');
const cache=new Map();
let changes=0,stationChanges=0,indexEstimate=0,reads=0,batches=0;
function stmt(sql){if(!cache.has(sql))cache.set(sql,db.prepare(sql));return cache.get(sql);}
const d1={
  prepare(sql){
    function bound(args){return {run:async()=>{
      const result=stmt(sql).run(...args),n=result.changes;changes+=n;
      const station=sql.includes('INSERT INTO italy_stations_snapshot(');
      if(station){stationChanges+=n;indexEstimate+=n;}
      // Emulated metric for this offline study: one explicit secondary index.
      // Real Cloudflare meta.rows_written must be checked on the tiny fixture.
      return {meta:{changes:n,rows_written:n+(station?n:0)}};
    },first:async()=>{reads++;return stmt(sql).get(...args);},all:async()=>{reads++;return {results:stmt(sql).all(...args)};}};}
    return {...bound([]),bind:(...args)=>bound(args)};
  },
  async batch(statements){
    batches++;db.exec('BEGIN');
    try{const results=[];for(const s of statements)results.push(await s.run());db.exec('COMMIT');return results;}
    catch(error){db.exec('ROLLBACK');throw error;}
  },
};
const dateOffset=(date,days)=>new Date(Date.parse(date+'T00:00:00Z')+days*86400000).toISOString().slice(0,10);
let now=Date.parse(dateOffset(sourceDay,1)+'T10:00:00Z');
const runner=new ItalyImport(d1,{now:()=>now});
await runner.initialize();
const runs=[];
for(let i=0;i<3;i++){
  const day=dateOffset(sourceDay,i+1),source=dateOffset(sourceDay,i);
  now=Date.parse(day+'T10:00:00Z');
  changes=stationChanges=indexEstimate=reads=batches=0;
  const t=performance.now();
  // The second and third runs replay the SAME input on artificial dates
  // only to measure the two-slot insert and later update, not as live data.
  const result=await runDailyItalyImport(rows,runner,day,source);
  const state=await runner.state();
  const pages=db.prepare('PRAGMA page_count').get().page_count;
  const pageSize=db.prepare('PRAGMA page_size').get().page_size;
  const snapshot=await italyReadSnapshot(d1,{lat:41.9,lon:12.5,dist:5},now);
  if(!result.published||snapshot.snapshotDate!==source)throw new Error('Offline publication did not complete');
  runs.push({kind:['cold_slot_0','cold_slot_1_simulated','reuse_slot_0_simulated'][i],
    durationMs:Math.round(performance.now()-t),stationRows:stationChanges,metadataRows:changes-stationChanges,
    secondaryIndexWritesEstimate:indexEstimate,d1ExpectedWrites:changes+indexEstimate,reservedWrites:state.spent,
    d1ReadCalls:reads,d1Batches:batches,sqliteBytes:pages*pageSize,rome5kmBoundingRows:snapshot.results.length});
}
const state=await runner.state();
const plan=db.prepare('EXPLAIN QUERY PLAN SELECT id,lat,lon,benzina_prix FROM italy_stations_snapshot WHERE slot=? AND generation=? AND lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?').all(state.active_slot,state.active_run,41.85,41.95,12.43,12.57).map(r=>r.detail);
const latitudeBandRows=db.prepare('SELECT COUNT(*) AS n FROM italy_stations_snapshot WHERE slot=? AND lat BETWEEN ? AND ?')
  .get(state.active_slot,41.85,41.95).n;
let pagesByObject=null;
try{pagesByObject=db.prepare('SELECT name,SUM(pgsize) AS bytes FROM dbstat GROUP BY name ORDER BY name').all();}catch{}
console.log(JSON.stringify({format:{encoding:'UTF-8',separator:'|',sourceDay},
  files:raw.map((bytes,i)=>({name:i?'prezzo_alle_8.csv':'anagrafica_impianti_attivi.csv',bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')})),
  parseMs,report,budget:italyBudgetEstimate(rows.length),runs,queryPlan:plan,latitudeBandRows,sqlitePagesByObject:pagesByObject,
  caveat:'Local SQLite only; secondary index writes are an estimate, not Cloudflare billing metrics.'},null,2));
db.close();
