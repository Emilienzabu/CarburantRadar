import {readFile} from 'node:fs/promises';
import {italyManifest,runDailyItalyImport} from './italy-import.mjs';

const URLS={
  stations:'https://www.mimit.gov.it/images/exportCSV/anagrafica_impianti_attivi.csv',
  prices:'https://www.mimit.gov.it/images/exportCSV/prezzo_alle_8.csv',
};
const columns={benzina:'benzina_prix',gasolio:'gasolio_prix',gpl:'gpl_prix',metano:'metano_prix'};
const stationHeader='idImpianto|Gestore|Bandiera|Tipo Impianto|Nome Impianto|Indirizzo|Comune|Provincia|Latitudine|Longitudine';
const priceHeader='idImpianto|descCarburante|prezzo|isSelf|dtComu';
const cleanHeader=line=>String(line||'').trim().toLowerCase();
function splitRecord(line,expected){
  // MIMIT describes a literal pipe delimiter. The 2026-12-02 extract has
  // ordinary quote characters in company/name fields, including unmatched
  // quotes, so do not interpret them as CSV syntax on an unambiguous row.
  const raw=line.split('|');
  if(raw.length===expected)return raw;
  // Also accept properly quoted embedded delimiters, but never guess which
  // unquoted text column owns a surplus pipe.
  let value='',quoted=false,closed=false;
  const result=[];
  for(let i=0;i<line.length;i++){
    const c=line[i];
    if(quoted){
      if(c==='"'&&line[i+1]==='"'){value+='"';i++;}
      else if(c==='"'){quoted=false;closed=true;}
      else value+=c;
    }else if(c==='|'){
      result.push(value);value='';closed=false;
    }else if(closed){return null;}
    else if(c==='"'&&value===''){quoted=true;}
    else value+=c;
  }
  if(quoted)return null;
  result.push(value);
  return result.length===expected?result:null;
}
function body(text){
  if(typeof text!=='string'||text.length>30_000_000||text.includes('\u0000'))throw new Error('CSV size or format rejected');
  return text.replace(/^\uFEFF/,'').split(/\r?\n/).filter(line=>line.trim());
}
function dayHeader(lines){
  const line=lines[0]?.trim()||'';
  const iso=line.match(/^Estrazione del (\d{4}-\d{2}-\d{2})$/i);
  const old=line.match(/^Estrazione del (\d{1,2})[/.](\d{1,2})[/.](\d{4})$/i);
  const date=iso?.[1]||(old&&old[3]+'-'+old[2].padStart(2,'0')+'-'+old[1].padStart(2,'0'));
  if(!date||Number.isNaN(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)throw new Error('Invalid extraction date');
  return date;
}
const numeric=value=>Number(String(value).trim().replace(',','.'));
const field=value=>String(value||'').trim().slice(0,180);
const idValid=value=>/^\d{1,12}$/.test(value?.trim()||'');
// The official daily dataset is published on the following day. Date
// freshness is tied to the extraction date, not the UTC write-budget day.
export function expectedItalianSourceDay(now=Date.now()){
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
  const value=key=>Number(parts.find(part=>part.type===key)?.value);
  return new Date(Date.UTC(value('year'),value('month')-1,value('day'))-86400000).toISOString().slice(0,10);
}
export function analyseItalianFiles(stationsText,pricesText,{day,minStations=10000}={}){
  const stationLines=body(stationsText),priceLines=body(pricesText);
  const stationDate=dayHeader(stationLines),priceDate=dayHeader(priceLines);
  if(priceDate!==day||stationDate!==day)throw new Error('Stale or mismatched Italian extraction date');
  if(cleanHeader(stationLines[1])!==cleanHeader(stationHeader)||cleanHeader(priceLines[1])!==cleanHeader(priceHeader))throw new Error('Unexpected Italian CSV columns');
  const report={sourceDay:day,stationRows:stationLines.length-2,priceRows:priceLines.length-2,malformedStations:0,
    invalidCoordinates:0,malformedPrices:0,unmappedPrices:0,unsupportedPrices:0,invalidPrices:0,acceptedPriceRows:0,stationsWithPrices:0};
  const stations=new Map(),seen=new Map();
  for(const line of stationLines.slice(2)){
    const c=splitRecord(line,10);
    if(!c||!idValid(c[0])){report.malformedStations++;continue;}
    const id=String(Number(c[0])),lat=numeric(c[8]),lon=numeric(c[9]);
    if(!c[8]?.trim()||!c[9]?.trim()||!Number.isFinite(lat)||lat<35||lat>48||!Number.isFinite(lon)||lon<6||lon>20){report.invalidCoordinates++;continue;}
    if(stations.has(id))throw new Error('Duplicate Italian station');
    stations.set(id,{id,gestore:field(c[1]),bandiera:field(c[2]),adresse:field(c[5]),ville:field(c[6]),provincia:field(c[7]),lat,lon,
      benzina_prix:null,gasolio_prix:null,gpl_prix:null,metano_prix:null});
  }
  for(const line of priceLines.slice(2)){
    const c=splitRecord(line,5);
    if(!c||!idValid(c[0])){report.malformedPrices++;continue;}
    const id=String(Number(c[0])),station=stations.get(id),key=columns[c[1]?.trim().toLowerCase()],price=numeric(c[2]);
    if(!station){report.unmappedPrices++;continue;}
    if(!key){report.unsupportedPrices++;continue;}
    if(!Number.isFinite(price)||price<=0||price>10||!['0','1'].includes(c[3]?.trim())){report.invalidPrices++;continue;}
    const self=c[3].trim()==='1',previous=seen.get(id+'|'+key);
    report.acceptedPriceRows++;
    if(previous===true&&!self)continue;
    if(previous===self&&station[key]!==null&&station[key]!==price)throw new Error('Conflicting same-mode Italian price');
    seen.set(id+'|'+key,self);station[key]=price;
  }
  if(report.malformedStations>report.stationRows*.02||report.malformedPrices>report.priceRows*.02)throw new Error('Italian CSV malformed-row threshold exceeded');
  const rows=[...stations.values()].filter(s=>Object.values(columns).some(key=>s[key]!==null)).sort((a,b)=>Number(a.id)-Number(b.id));
  report.validStations=stations.size;report.stationsWithPrices=rows.length;
  report.coverage=report.stationRows?rows.length/report.stationRows:0;
  if(rows.length<minStations||report.coverage<.8)throw new Error('Italian snapshot coverage insufficient');
  return {rows,report};
}
export function parseItalianFiles(stationsText,pricesText,options){return analyseItalianFiles(stationsText,pricesText,options).rows;}
async function boundedText(url,load=fetch){
  const response=await load(url,{redirect:'manual',signal:AbortSignal.timeout(30000)});
  if(!response.ok||!response.body)throw new Error('Italian source unavailable');
  const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let bytes=0,text='';
  for(;;){const {done,value}=await reader.read();if(done)break;
    bytes+=value.byteLength;if(bytes>40_000_000){void reader.cancel();throw new Error('Italian source too large');}
    text+=decoder.decode(value,{stream:true});}
  return text+decoder.decode();
}
// Offline runner: the large CSV merge never runs inside a public/free Worker.
// Source reading is separate from the private, fenced D1 RPC transport.
export async function prepareItalianDaily({day,files,load,minStations=10000}){
  const [stations,prices]=files?await Promise.all(files.map(file=>readFile(file,'utf8'))):
    await Promise.all([boundedText(URLS.stations,load),boundedText(URLS.prices,load)]);
  const {rows,report}=analyseItalianFiles(stations,prices,{day,minStations});
  return {rows,report,manifest:await italyManifest(rows)};
}
export async function refreshItalianDaily({day,sourceDay=expectedItalianSourceDay(),client,files,load,minStations=10000}){
  const {rows}=await prepareItalianDaily({day:sourceDay,files,load,minStations});
  return runDailyItalyImport(rows,client,day,sourceDay);
}
