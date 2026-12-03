const encoder=new TextEncoder();
const hash=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(text))),b=>b.toString(16).padStart(2,'0')).join('');
export const ITALY_BATCH_SIZE=32;
const DAILY_BUDGET=75000;
const PER_ROW_ESTIMATE=3; // table + index and conservative replacement overhead
const ZERO='0'.repeat(64);
const DAY=86400000;
const dateOf=now=>new Date(now).toISOString().slice(0,10);
const previousDay=day=>dateOf(Date.parse(day+'T00:00:00Z')-DAY);
const uuid=()=>crypto.randomUUID();
const hex=value=>typeof value==='string'&&/^[0-9a-f]{64}$/.test(value||'');
const fields=['id','gestore','bandiera','adresse','ville','provincia','lat','lon','benzina_prix','gasolio_prix','gpl_prix','metano_prix'];
const fuelFields=fields.slice(8);
export function italyBudgetEstimate(count) {
  const lots=Math.ceil(count/ITALY_BATCH_SIZE);
  return {count,lots,conservativeWrites:count*PER_ROW_ESTIMATE+lots*4+12,limit:DAILY_BUDGET};
}
const validText=value=>typeof value==='string'&&value.length<=180;
function rowValid(row){
  return row&&typeof row==='object'&&typeof row.id==='string'&&/^[0-9]{1,12}$/.test(row.id)&&
    fields.slice(1,6).every(key=>validText(row[key]))&&Number.isFinite(row.lat)&&Math.abs(row.lat)<=90&&
    Number.isFinite(row.lon)&&Math.abs(row.lon)<=180&&fuelFields.every(key=>row[key]===null||(Number.isFinite(row[key])&&row[key]>0&&row[key]<=10));
}
export async function italyManifest(rows){
  if(!Array.isArray(rows)||!rows.length||rows.some(row=>!rowValid(row)))throw new Error('Invalid Italian snapshot');
  let chain=ZERO;
  for(let offset=0;offset<rows.length;offset+=ITALY_BATCH_SIZE){
    chain=await hash(chain+':'+await hash(JSON.stringify(rows.slice(offset,offset+ITALY_BATCH_SIZE))));
  }
  return {count:rows.length,digest:chain};
}

const schema=[
  "CREATE TABLE IF NOT EXISTS italy_import_state (id INTEGER PRIMARY KEY CHECK(id=1), active_slot INTEGER, active_run TEXT, published_day TEXT, published_job_day TEXT, published_at INTEGER, pending_run TEXT, pending_slot INTEGER, pending_day TEXT, pending_source_day TEXT, digest TEXT, expected INTEGER, next_offset INTEGER, chain TEXT, last_id TEXT, last_offset INTEGER, last_hash TEXT, budget_day TEXT, spent INTEGER NOT NULL DEFAULT 0)",
  "INSERT OR IGNORE INTO italy_import_state(id, spent) VALUES (1,0)",
  "CREATE TABLE IF NOT EXISTS italy_stations_snapshot (slot INTEGER NOT NULL,id TEXT NOT NULL,generation TEXT NOT NULL,gestore TEXT,bandiera TEXT,adresse TEXT,ville TEXT,provincia TEXT,lat REAL NOT NULL,lon REAL NOT NULL,benzina_prix REAL,gasolio_prix REAL,gpl_prix REAL,metano_prix REAL,PRIMARY KEY(slot,id)) WITHOUT ROWID",
  "CREATE INDEX IF NOT EXISTS idx_italy_snapshot_geo ON italy_stations_snapshot(slot,lat,lon)",
];
export class ItalyImport {
  constructor(db,{now=Date.now,maxBudget=DAILY_BUDGET,minCount=10000}={}){
    this.db=db;this.now=now;this.maxBudget=Math.min(maxBudget,DAILY_BUDGET);this.minCount=minCount;
  }
  async initialize(){await this.db.batch(schema.map(sql=>this.db.prepare(sql)));}
  state(){return this.db.prepare('SELECT * FROM italy_import_state WHERE id=1').first();}
  async begin({day,sourceDay=day,count,digest}){
    const today=dateOf(this.now());
    if(day!==today||![day,previousDay(day)].includes(sourceDay)||!hex(digest)||!Number.isSafeInteger(count)||count<this.minCount||
        italyBudgetEstimate(count).conservativeWrites>this.maxBudget)throw new Error('Snapshot outside budget or date');
    const s=await this.state();
    if(s.published_day===sourceDay)return {alreadyPublished:true};
    if(s.published_day&&s.published_day>sourceDay)throw new Error('Older source snapshot rejected');
    if(s.published_job_day===today)throw new Error('Daily publication already completed');
    if(s.pending_day===today){
      if(s.digest!==digest||s.expected!==count||s.pending_source_day!==sourceDay)throw new Error('Another daily import is already reserved');
      return {run:s.pending_run,next:s.next_offset,chain:s.chain};
    }
    const run=uuid(),slot=s.active_slot===0?1:0;
    // Compare-and-swap as a second fence in case two coordinators were
    // accidentally pointed to the same D1 database.
    const result=await this.db.prepare(`UPDATE italy_import_state SET pending_run=?,pending_slot=?,pending_day=?,pending_source_day=?,digest=?,expected=?,
      next_offset=0,chain=?,last_id=NULL,last_offset=NULL,last_hash=NULL,budget_day=?,spent=CASE WHEN budget_day=? THEN spent+1 ELSE 1 END
      WHERE id=1 AND (pending_day IS NULL OR pending_day<>?) AND (published_job_day IS NULL OR published_job_day<>?)
        AND (published_day IS NULL OR published_day<?)`)
      .bind(run,slot,today,sourceDay,digest,count,ZERO,today,today,today,today,sourceDay).run();
    if(result.meta?.changes!==1)throw new Error('Another daily import was started');
    return {run,next:0,chain:ZERO};
  }
  async append({run,offset,rows}){
    const today=dateOf(this.now()),s=await this.state();
    if(s.pending_run!==run||s.pending_day!==today||!Array.isArray(rows)||!rows.length||rows.length>ITALY_BATCH_SIZE||
      rows.some(row=>!rowValid(row))||!Number.isSafeInteger(offset))throw new Error('Invalid batch or inactive import');
    const batchHash=await hash(JSON.stringify(rows));
    if(offset===s.last_offset&&s.last_hash===batchHash)return {next:s.next_offset,chain:s.chain,replayed:true};
    if(offset!==s.next_offset||rows.length!==Math.min(ITALY_BATCH_SIZE,s.expected-offset))throw new Error('Batch outside expected sequence');
    let last=s.last_id;
    for(const row of rows){if(last!==null&&Number(row.id)<=Number(last))throw new Error('Duplicate or unordered station');last=row.id;}
    const chain=await hash(s.chain+':'+batchHash);
    const cost=rows.length*PER_ROW_ESTIMATE+4;
    // Reserve the pessimistic cost before issuing writes. A failed or
    // interrupted batch consumes the reservation until the UTC reset.
    const reserve=await this.db.prepare(`UPDATE italy_import_state SET spent=spent+? WHERE id=1 AND pending_run=? AND next_offset=?
        AND budget_day=? AND spent+?<=?`).bind(cost,run,offset,today,cost,this.maxBudget).run();
    if(reserve.meta?.changes!==1)throw new Error('Daily write budget exhausted or concurrent batch');
    const insert=this.db.prepare(`INSERT INTO italy_stations_snapshot(slot,id,generation,gestore,bandiera,adresse,ville,provincia,lat,lon,benzina_prix,gasolio_prix,gpl_prix,metano_prix)
      SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM italy_import_state WHERE id=1 AND pending_run=? AND next_offset=? AND pending_slot=?)
      ON CONFLICT(slot,id) DO UPDATE SET generation=excluded.generation,gestore=excluded.gestore,bandiera=excluded.bandiera,adresse=excluded.adresse,
      ville=excluded.ville,provincia=excluded.provincia,lat=excluded.lat,lon=excluded.lon,benzina_prix=excluded.benzina_prix,
      gasolio_prix=excluded.gasolio_prix,gpl_prix=excluded.gpl_prix,metano_prix=excluded.metano_prix`);
    const statements=rows.map(row=>insert.bind(s.pending_slot,row.id,run,...fields.slice(1).map(key=>row[key]),run,offset,s.pending_slot));
    statements.push(this.db.prepare(`UPDATE italy_import_state SET next_offset=?,chain=?,last_id=?,last_offset=?,last_hash=?
      WHERE id=1 AND pending_run=? AND next_offset=?`).bind(offset+rows.length,chain,last,offset,batchHash,run,offset));
    const result=await this.db.batch(statements);
    if(result.at(-1)?.meta?.changes!==1)throw new Error('Import batch fenced');
    const measurable=result.every(r=>Number.isSafeInteger(r.meta?.rows_written)&&r.meta.rows_written>=0);
    const measured=measurable?result.reduce((n,r)=>n+r.meta.rows_written,0):Infinity;
    if(!measurable||measured>cost) {
      // Stop future batches rather than silently assuming fewer write units.
      await this.db.prepare('UPDATE italy_import_state SET spent=? WHERE id=1 AND pending_run=?').bind(this.maxBudget,run).run();
      throw new Error('Observed write cost exceeds reserved estimate');
    }
    return {next:offset+rows.length,chain,measuredWrites:measured,reservedWrites:cost};
  }
  async publish(run){
    const s=await this.state(),today=dateOf(this.now());
    if(s.active_run===run&&s.published_job_day===today)return {published:true,replayed:true};
    if(s.pending_run!==run||s.pending_day!==today||s.next_offset!==s.expected||s.chain!==s.digest||s.spent>=this.maxBudget)
      throw new Error('Incomplete or over-budget import');
    const count=await this.db.prepare('SELECT COUNT(*) AS n FROM italy_stations_snapshot WHERE slot=? AND generation=?').bind(s.pending_slot,run).first();
    if(count.n!==s.expected)throw new Error('Incomplete station snapshot');
    const result=await this.db.prepare(`UPDATE italy_import_state SET active_slot=pending_slot,active_run=pending_run,
      published_day=pending_source_day,published_job_day=pending_day,published_at=?,pending_run=NULL,pending_slot=NULL,pending_day=NULL,pending_source_day=NULL,spent=spent+1
      WHERE id=1 AND pending_run=? AND next_offset=expected AND chain=digest AND spent<?`).bind(this.now(),run,this.maxBudget).run();
    if(result.meta?.changes!==1)throw new Error('Import publish fenced');
    return {published:true,count:count.n};
  }
}

export async function runDailyItalyImport(rows,client,day,sourceDay=day){
  const {count,digest}=await italyManifest(rows);
  const started=await client.begin({day,sourceDay,count,digest});
  if(started.alreadyPublished)return started;
  let offset=started.next;
  while(offset<count){
    const result=await client.append({run:started.run,offset,rows:rows.slice(offset,offset+ITALY_BATCH_SIZE)});
    if(result.next<=offset)throw new Error('Import did not advance');
    offset=result.next;
  }
  return client.publish(started.run);
}

export async function italyReadSnapshot(db,{lat,lon,dist},now=Date.now()){
  const state=await db.prepare('SELECT active_slot,active_run,published_day,published_at FROM italy_import_state WHERE id=1').first();
  if(!state?.active_run||!state.published_day||now-state.published_at>2*DAY||
    Date.parse(dateOf(now))-Date.parse(state.published_day)>2*DAY)throw new Error('Italian snapshot unavailable or stale');
  const delta=dist/111,lonDelta=dist/(111*Math.max(0.01,Math.abs(Math.cos(lat*Math.PI/180))));
  const result=await db.prepare(`SELECT s.id,s.gestore,s.bandiera,s.adresse,s.ville,s.provincia,s.lat,s.lon,s.benzina_prix,s.gasolio_prix,s.gpl_prix,s.metano_prix
    FROM italy_stations_snapshot s WHERE s.slot=? AND s.generation=?
      AND s.lat BETWEEN ? AND ? AND s.lon BETWEEN ? AND ?`).bind(state.active_slot,state.active_run,lat-delta,lat+delta,lon-lonDelta,lon+lonDelta).all();
  return {results:result.results||[],snapshotDate:state.published_day};
}
