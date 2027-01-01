import {connectMenu,recordPrices,navURL} from './menu.mjs';
import {fuels,parse,price,normal,miles,difference,source} from './fuel.mjs?v=2';
import {locate,gps,route,along} from './journey.mjs';

const $=id=>document.getElementById(id);
const query=$('query'), fuel=$('fuel'), radius=$('radius'), status=$('status');
const date=new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/London'});
let stations=[], origin, limit=20, map, pins, timer, request=0, trip, corridor, mode='radar', busy=false;
const favourites=new Set();
for(const [key,label] of Object.entries(fuels)) fuel.add(new Option(label,key));
const fields=['litres','mpg','fuel','radius','width','alertPrice'];
try{
  const prefs=JSON.parse(localStorage.getItem('cr_uk')||'{}');
  for(const field of fields)if(prefs[field])$(field).value=prefs[field];
  for(const id of prefs.favourites||[])favourites.add(id);
}catch{}
function save(){
  const prefs={favourites:[...favourites]};
  for(const field of fields)prefs[field]=$(field).value;
  try{localStorage.setItem('cr_uk',JSON.stringify(prefs))}catch{}
}

function add(parent,tag,value){
  const node=document.createElement(tag);
  node.textContent=value;
  parent.append(node);
  return node;
}
let preferNear=false;
function openFilters(){$('filters').showModal()}
$('filtersOpen').onclick=$('summary').onclick=openFilters;
connectMenu({
  favourites,save,reset,stations:()=>stations,centre:()=>origin,
  area(centre){
    query.value='';origin=centre;$('saved').checked=false;display('radar');
  },
  onlySaved(){
    query.value='';origin=null;$('saved').checked=true;display('radar');
  }
});
for(const btn of document.querySelectorAll('.cr-radar-close'))btn.onclick=()=>btn.closest('dialog').close();
$('apply').onclick=()=>{$('filters').close();reset()};
$('manual').onclick=()=>{
  $('address').hidden=!$('address').hidden;
  $('manual').setAttribute('aria-expanded',String(!$('address').hidden));
  if(!$('address').hidden)query.focus();
};
function setOrder(near){
  preferNear=near;
  $('sort').value=near&&origin?'near':'price';
  reset();
  if(near&&!origin)$('message').textContent='Use Near me or search an area to sort by distance.';
  else $('message').textContent='';
}
$('cheap').onclick=()=>setOrder(false);
$('near').onclick=()=>setOrder(true);
function reset(){limit=20;render()}
function cancel(){
  request++;
  $('message').textContent='';
  clearTimeout(timer);
}
function display(tab){
  cancel();
  mode=tab;
  if(tab!=='trip'&&origin&&preferNear)$('sort').value='near';
  $('heading').textContent=({map:'Map',radar:'Radar',trip:'Journey',analysis:'Analysis'})[tab];
  $('modes').hidden=mode!=='radar';
  document.body.dataset.mode=mode;
  for(const btn of document.querySelectorAll('nav button'))btn.setAttribute('aria-pressed',String(btn.dataset.mode===mode));
  $('analysis').hidden=mode!=='analysis';
  $('journey').hidden=mode!=='trip';
  $('search').hidden=mode==='trip';
  $('width').hidden=mode!=='trip';
  reset();
  window.scrollTo(0,0);
}
for(const btn of document.querySelectorAll('nav button'))btn.onclick=()=>display(btn.dataset.mode);
function render(){
  const journey=mode==='trip';
  $('radius').setAttribute('aria-label','Radius from search centre');
  radius.hidden=journey;
  const idle=!journey && !origin && !query.value.trim() && !$('saved').checked;
  $('ready').hidden=!idle;
  $('saveArea').hidden=journey||!origin;
  $('results').hidden=idle && !loadError;
  $('cheap').setAttribute('aria-pressed',String(!preferNear&&$('sort').value==='price'));
  $('near').setAttribute('aria-pressed',String(preferNear));
  $('summary').textContent=fuels[fuel.value]+' · '+$('litres').value+' L'+(origin&&!journey?' · '+radius.value+' mi':'')+($('saved').checked?' · Favourites':'')+' ›';
  if(idle)return;
  const sort=$('sort');
  sort.options[1].disabled=journey?!trip:!origin;
  sort.options[2].disabled=journey||!origin;
  if(sort.selectedOptions[0].disabled)sort.value='price';
  if(!stations.length)return;
  const key=fuel.value, term=normal(query.value);
  const litres=+$('litres').value||50, mpg=+$('mpg').value||45;
  const alert=+$('alertPrice').value*10;
  const hits=[];
  for(const s of stations){
    const p=s.prices[key];
    if(!p||(!$('older').checked && Date.now()-p.time>30*86400000)||
      ($('saved').checked&&!favourites.has(s.id))||($('allDay').checked&&!s.allDay))continue;
    let distance=null;
    if(journey){
      if(!trip||!corridor.has(s))continue;
      distance=corridor.get(s);
    }else if(origin){
      distance=miles(s,origin);
      if(distance>+radius.value)continue;
    }else if(!s.search.includes(term))continue;
    const total=p.ticks*(litres+(!journey?2*distance*4.54609/mpg:0))/1000;
    hits.push({s,...p,distance,total});
  }
  const compare={near:(a,b)=>a.distance-b.distance,total:(a,b)=>a.total-b.total,recent:(a,b)=>b.time-a.time,price:(a,b)=>a.ticks-b.ticks};
  hits.sort(compare[sort.value]);
  $('list').replaceChildren();$('chart').replaceChildren();
  $('more').hidden=hits.length<=limit;
  $('count').textContent=hits.length.toLocaleString('en-GB');
  const prices=hits.map(p=>p.ticks);
  const low=Math.min(...prices), high=Math.max(...prices);
  $('low').textContent=hits.length?price(low):'–';
  $('average').textContent=hits.length?price(prices.reduce((a,b)=>a+b)/hits.length):'–';
  if(!hits.length){
    status.textContent=$('saved').checked?'No favourite stations match. Turn off the favourites filter to see all stations.':journey&&!trip?'Enter a destination to compare stations along your route.':'No matching prices. Try a wider area or change the filters.';
    $('map').hidden=true;
    return;
  }
  const summary=[];
  if(journey)summary.push(trip.length.toFixed(1)+' mi drive · distances to route are straight-line, not driving detours');
  else if(origin)summary.push(origin.label||'Near your location');
  if(hits.length>1&&(journey||origin||term||$('saved').checked))summary.push(difference(low,high,litres)+' between lowest and highest for '+litres+' litres');
  if(!journey&&!origin&&!term)summary.push('UK results · Search an area to compare nearby stations.');
  if(alert)summary.push(prices.filter(p=>p<=alert).length+' at or below your target');
  status.textContent=summary.join(' · ');
  if(mode==='analysis'){
    const chart=$('chart');
    add(chart,'p','Highest: '+price(high)+' · Cheapest fill: '+difference(0,low,litres)+' for '+litres+' L');
    const groups=new Map();
    for(const {s} of hits){
      for(const [code,p] of Object.entries(s.prices)){
        if(!$('older').checked&&Date.now()-p.time>30*86400000)continue;
        if(!groups.has(code))groups.set(code,[]);
        groups.get(code).push(p.ticks);
      }
    }
    add(chart,'small','Average by fuel at matching stations');
    const averages=Array.from(groups,([code,values])=>({code,n:values.length,value:values.reduce((a,b)=>a+b)/values.length}));
    for(const {code,n,value} of averages.sort((a,b)=>a.value-b.value)){
      add(chart,'div',fuels[code]+' · '+price(value)+' ('+n+')');
      const bar=add(chart,'div','');bar.className='bar';
      add(bar,'div','').style.width=100*value/Math.max(...averages.map(a=>a.value))+'%';
    }
  }
  for(const {s,ticks,time,distance,total} of hits.slice(0,limit)){
    const card=add($('list'),'article',''), top=add(card,'div','');
    if(ticks===low)card.className='best';
    top.className='line';
    add(top,'strong',s.name);add(top,'b',price(ticks));
    add(card,'div',s.address);
    add(card,'small',(distance===null?'':distance.toFixed(1)+(journey?' mi from route · ':' mi · '))+
        (s.allDay?'24h · ':'')+'Price changed '+date.format(time));
    if(alert&&ticks<=alert)add(card,'div','✓ At or below target').style.color='#68d8a8';
    const cost=add(card,'div','');cost.className='line';
    add(cost,'span',difference(0,ticks,litres)+' / '+litres+' L');
    add(cost,'small',ticks===low?'Lowest price':'+'+difference(low,ticks,litres)+' vs lowest');
    if(!journey&&origin)add(card,'small','Est. £'+total.toFixed(2)+' including return drive');
    const links=add(card,'div','');links.className='line';
    const link=add(links,'a',journey?'Route via station':'Directions');
    const url=new URL('https://www.google.com/maps/dir/');
    const point=p=>p.lat+','+p.lon;
    url.search=new URLSearchParams({api:1,travelmode:'driving',destination:point(journey?trip.end:s),
      ...(journey?{origin:point(trip.start),waypoints:point(s)}:origin?{origin:point(origin)}:{})});
    link.href=journey?url.href:navURL(s,url.href);link.rel='noopener';link.target='_blank';
    const star=add(links,'button',favourites.has(s.id)?'★ Saved':'☆ Save');star.className='secondary';
    star.onclick=()=>{
      if(favourites.has(s.id))favourites.delete(s.id);else favourites.add(s.id);
      save();recordPrices();render();
    };
  }
  drawMap(hits,journey);
}
function drawMap(hits,journey){
  const box=$('map');
  box.hidden=false;
  if(!window.L){box.textContent='Map unavailable. Use the directions links below.';return}
  if(!box.offsetWidth)return;
  if(!map){
    map=L.map('map',{scrollWheelZoom:false});
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(map);
    pins=L.featureGroup().addTo(map);
  }
  pins.clearLayers();map.invalidateSize();
  for(const {s,ticks} of hits.slice(0,60).reverse()){
    const label=price(ticks);
    const popup=document.createElement('div');
    add(popup,'strong',s.name+' · '+label);add(popup,'div',s.address);
    const go=add(popup,'a','Directions');
    go.href=navURL(s,'https://www.google.com/maps/dir/?api=1&destination='+s.lat+','+s.lon);
    go.target='_blank';go.rel='noopener';
    L.marker([s.lat,s.lon],{icon:L.divIcon({className:'pin',html:label.slice(0,-2),iconSize:[62,28]})}).bindPopup(popup).addTo(pins);
  }
  if(journey)L.polyline(trip.points.map(p=>[p.lat,p.lon]),{color:'#2454e6'}).addTo(pins);
  else if(origin)L.circleMarker([origin.lat,origin.lon]).bindPopup('Search centre').addTo(pins);
  map.fitBounds(pins.getBounds(),{padding:[36,30],maxZoom:15});
}
query.oninput=()=>{cancel();origin=null;timer=setTimeout(reset,200)};
async function search(useGps){
  cancel();
  const token=request;
  $('message').textContent='Finding location…';
  try{
    const match=!useGps && stations.find(s=>s.postcode && normal(s.postcode)===normal(query.value));
    const centre=match?{lat:match.lat,lon:match.lon,label:'Near '+match.postcode}:await (useGps?gps():locate(query.value));
    if(token!==request)return;
    origin=centre;
    if(preferNear)$('sort').value='near';
    if(useGps)query.value='';
    $('message').textContent='';reset();
  }catch(e){if(token===request)$('message').textContent=e.message}
}
$('search').onsubmit=e=>{e.preventDefault();search(!query.value.trim())};
$('locate').onclick=()=>search(true);
function measure(){if(trip)corridor=along(stations,trip.points,+$('width').value)}
$('journey').onsubmit=async e=>{
  e.preventDefault();cancel();trip=null;reset();
  const token=request;
  $('message').textContent='Finding driving route…';
  try{
    const start=await locate($('start').value);
    if(token!==request)return;
    const end=await locate($('end').value);
    if(token!==request)return;
    const result=await route(start,end);
    if(token!==request)return;
    trip={...result,start,end};measure();$('message').textContent='';reset();
  }catch(e){if(token===request)$('message').textContent=e.message}
};
$('start').oninput=$('end').oninput=()=>{cancel();trip=null;reset()};
for(const id of [...fields,'saved','older','sort','allDay']){
  $(id).onchange=()=>{
    if(!$(id).validity.valid||(!$(id).value&&id!=='alertPrice'))$(id).value=$(id).defaultValue;
    if(id==='width')measure();
    if(id==='sort')preferNear=$('sort').value==='near';
    save();reset();
  };
}
$('more').onclick=()=>{limit+=20;render()};
let loadError=false;
async function load(){
  if(busy)return;
  busy=true;$('retry').hidden=true;
  if(!stations.length)status.textContent='Loading Fuel Finder prices…';
  try{
    const response=await fetch(source,{cache:'no-cache',signal:AbortSignal.timeout(45000)});
    if(!response.ok)throw Error();
    const data=parse(await response.text());
    if(data.stations.length<4000||Date.now()-data.latest>72*3600000)throw Error();
    stations=data.stations;loadError=false;recordPrices();
    try{localStorage.setItem('cr_pays','uk')}catch{}
    $('stamp').textContent='UK time · Latest price change in file: '+date.format(data.latest);
    measure();render();
  }catch{
    if(!stations.length)status.textContent='Recent prices are unavailable. Please try again later.';
    else $('stamp').textContent='Refresh failed. Showing previously loaded prices.';
    loadError=true;$('results').hidden=false;$('retry').hidden=false;
  }finally{busy=false}
}
$('retry').onclick=load;
let checked=Date.now();
function refresh(){
  if(!document.hidden&&Date.now()-checked>=3600000){checked=Date.now();load()}
}
document.addEventListener('visibilitychange',refresh);
setInterval(refresh,60000);
matchMedia('(max-width:720px)').addEventListener('change',()=>render());
load();
