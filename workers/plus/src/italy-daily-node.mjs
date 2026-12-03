import {readFile} from 'node:fs/promises';
import {italyManifest,runDailyItalyImport} from './italy-import.mjs';

const URLS={
  stations:'https://www.mimit.gov.it/images/exportCSV/anagrafica_impianti_attivi.csv',
  prices:'https://www.mimit.gov.it/images/exportCSV/prezzo_alle_8.csv',
};
const columns={benzina:'benzina_prix',gasolio:'gasolio_prix',gpl:'gpl_prix',metano:'metano_prix'};
function split(line){
  const result=[];let value='',quoted=false;
  for(let i=0;i<line.length;i++){
    const c=line[i];
    if(c==='"'){if(quoted&&line[i+1]==='"'){value+='"';i++;}else quoted=!quoted;}
    else if(c==='|'&&!quoted){result.push(value);value='';}else value+=c;
  }
  if(quoted)throw new Error('Invalid quoted CSV field');
  return [...result,value];
}
function body(text){
  if(typeof text!=='string'||text.length>30_000_000)throw new Error('CSV size rejected');
  return text.replace(/^\uFEFF/,'').split(/\r?\n/).filter(line=>line.trim());
}
function dayHeader(lines){
  const match=lines[0]?.match(/\b(\d{1,2})[/.](\d{1,2})[/.](\d{4})\b/);
  if(!match)throw new Error('Missing extraction date');
  const date=match[3]+'-'+match[2].padStart(2,'0')+'-'+match[1].padStart(2,'0');
  if(Number.isNaN(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)throw new Error('Invalid extraction date');
  return date;
}
const numeric=value=>Number(String(value).trim().replace(',','.'));
const field=value=>String(value||'').trim().slice(0,180);
export function parseItalianFiles(stationsText,pricesText,{day,minStations=10000}={}){
  const stationLines=body(stationsText),priceLines=body(pricesText);
  const stationDate=dayHeader(stationLines),priceDate=dayHeader(priceLines);
  if(priceDate!==day||stationDate!==day)throw new Error('Stale or mismatched Italian extraction date');
  const stations=new Map(),seen=new Map();
  for(const line of stationLines.slice(1)){
    const c=split(line);
    if(!/^\d{1,12}$/.test(c[0]?.trim()||''))continue;
    const id=String(Number(c[0])),lat=numeric(c[8]),lon=numeric(c[9]);
    if(c.length<10||!c[8]?.trim()||!c[9]?.trim()||!Number.isFinite(lat)||lat<35||lat>48||!Number.isFinite(lon)||lon<6||lon>20)continue;
    if(stations.has(id))throw new Error('Duplicate Italian station');
    stations.set(id,{id,gestore:field(c[1]),bandiera:field(c[2]),adresse:field(c[5]),ville:field(c[6]),provincia:field(c[7]),lat,lon,
      benzina_prix:null,gasolio_prix:null,gpl_prix:null,metano_prix:null});
  }
  for(const line of priceLines.slice(1)){
    const c=split(line);
    if(!/^\d{1,12}$/.test(c[0]?.trim()||''))continue;
    const id=String(Number(c[0])),station=stations.get(id),key=columns[c[1]?.trim().toLowerCase()],price=numeric(c[2]);
    if(!station||!key||!Number.isFinite(price)||price<=0||price>10||!['0','1'].includes(c[3]?.trim()))continue;
    const self=c[3].trim()==='1';
    const previous=seen.get(id+'|'+key);
    if(previous===true&&!self)continue;
    if(previous===self&&station[key]!==null&&station[key]!==price)throw new Error('Conflicting same-mode Italian price');
    seen.set(id+'|'+key,self);station[key]=price;
  }
  const rows=[...stations.values()].filter(s=>Object.values(columns).some(key=>s[key]!==null)).sort((a,b)=>Number(a.id)-Number(b.id));
  if(rows.length<minStations||rows.length<stations.size*.8)throw new Error('Italian snapshot coverage insufficient');
  return rows;
}
async function boundedText(url,load=fetch){
  const response=await load(url,{redirect:'manual',signal:AbortSignal.timeout(30000)});
  if(!response.ok||!response.body)throw new Error('Italian source unavailable');
  const reader=response.body.getReader(),decoder=new TextDecoder();let bytes=0,text='';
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
  const rows=parseItalianFiles(stations,prices,{day,minStations});
  return {rows,manifest:await italyManifest(rows)};
}
export async function refreshItalianDaily({day,client,files,load,minStations=10000}){
  const {rows}=await prepareItalianDaily({day,files,load,minStations});
  return runDailyItalyImport(rows,client,day);
}
