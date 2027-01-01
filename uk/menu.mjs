// Use the same line icons as the French application.
const icons={
  "bell": "<path d=\"M6 9a6 6 0 0 1 12 0c0 5 2 6 2 6H4s2-1 2-6\"/><path d=\"M10 19a2 2 0 0 0 4 0\"/>",
  "car": "<path d=\"M5 11l2-5h10l2 5M3 16v-3a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v3zM6 16v2m12-2v2M6 13h2m8 0h2\"/>",
  "pin": "<path d=\"M12 21s7-6.5 7-11a7 7 0 1 0-14 0c0 4.5 7 11 7 11z\"/><circle cx=\"12\" cy=\"10\" r=\"2.5\"/>",
  "map": "<polygon points=\"3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21\"/><line x1=\"9\" y1=\"3\" x2=\"9\" y2=\"18\"/><line x1=\"15\" y1=\"6\" x2=\"15\" y2=\"21\"/>",
  "settings": "<circle cx=\"12\" cy=\"12\" r=\"3\"/><path d=\"M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z\"/>",
  "user": "<circle cx=\"12\" cy=\"8\" r=\"3.5\"/><path d=\"M5 20c0-4 3-6.5 7-6.5s7 2.5 7 6.5\"/>",
  "download": "<path d=\"M12 3v13\"/><polyline points=\"7 11 12 16 17 11\"/><line x1=\"4\" y1=\"20\" x2=\"20\" y2=\"20\"/>",
  "info": "<circle cx=\"12\" cy=\"12\" r=\"9\"/><line x1=\"12\" y1=\"11\" x2=\"12\" y2=\"16\"/><circle cx=\"12\" cy=\"7.5\" r=\"0.7\" fill=\"currentColor\" stroke=\"none\"/>",
  "star": "<polygon points=\"12 2 15 9 22 9.5 16.5 14 18.5 21 12 17 5.5 21 7.5 14 2 9.5 9 9\"/>",
  "compass": "<circle cx=\"12\" cy=\"12\" r=\"9\"/><polygon points=\"16.24,7.76 14.12,14.12 7.76,16.24 9.88,9.88\" fill=\"currentColor\" stroke=\"none\"/>",
  "fuel": "<path d=\"M4 21V8a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v13\"/><path d=\"M4 12h9\"/><path d=\"M15 8l3 2v7a1.5 1.5 0 0 0 3 0v-5l-2-2\"/><line x1=\"3\" y1=\"21\" x2=\"15\" y2=\"21\"/>",
  "mail": "<rect x=\"3\" y=\"5\" width=\"18\" height=\"14\" rx=\"1.5\"/><polyline points=\"3 6 12 13 21 6\"/>",
  "file": "<path d=\"M6 2h9l5 5v15H6z\"/><line x1=\"8\" y1=\"11\" x2=\"16\" y2=\"11\"/><line x1=\"8\" y1=\"14\" x2=\"16\" y2=\"14\"/><line x1=\"8\" y1=\"17\" x2=\"13\" y2=\"17\"/>",
  "lock": "<rect x=\"5\" y=\"11\" width=\"14\" height=\"9\" rx=\"1.5\"/><path d=\"M8 11V7a4 4 0 0 1 8 0v4\"/>",
  "coins": "<ellipse cx=\"9\" cy=\"6\" rx=\"6\" ry=\"3\"/><path d=\"M3 6v5c0 1.7 2.7 3 6 3 .7 0 1.4-.1 2-.2M3 11v5c0 1.7 2.7 3 6 3 .7 0 1.4-.1 2-.2\"/><ellipse cx=\"16.5\" cy=\"12\" rx=\"4.5\" ry=\"2.5\"/><path d=\"M12 12v5c0 1.4 2 2.5 4.5 2.5S21 18.4 21 17v-5\"/>",
  "chart": "<line x1=\"4\" y1=\"20\" x2=\"20\" y2=\"20\"/><rect x=\"6\" y=\"13\" width=\"3\" height=\"7\"/><rect x=\"11\" y=\"9\" width=\"3\" height=\"11\"/><rect x=\"16\" y=\"5\" width=\"3\" height=\"15\"/>",
  "back": "<line x1=\"20\" y1=\"12\" x2=\"6\" y2=\"12\"/><polyline points=\"11 6 5 12 11 18\"/>",
  "check": "<polyline points=\"4 12 9 17 20 6\"/>"
};
import {fuels,price} from './fuel.mjs?v=2';

const $=id=>document.getElementById(id);
const panel=$('sideMenu'), home=$('crV07Main'), detail=$('crV07Detail');
const storageKey='cr_uk_menu_v1';
let opt={vehicles:[],places:[],targets:{},history:{},theme:'system',navigation:'maps'};
try{Object.assign(opt,JSON.parse(localStorage.getItem(storageKey)||'{}'))}catch{}
function persist(){
  try{localStorage.setItem(storageKey,JSON.stringify(opt))}
  catch{$('message').textContent='Storage unavailable. Changes apply to this tab only.'}
}
const system=matchMedia('(prefers-color-scheme: light)');
function applyTheme(){
  document.documentElement.dataset.theme=opt.theme==='system'?(system.matches?'light':'dark'):opt.theme;
}
applyTheme();system.addEventListener('change',applyTheme);
let installEvent;
window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();installEvent=event});
if('serviceWorker' in navigator)navigator.serviceWorker.register('../service-worker.js').catch(()=>{});

function el(parent,tag,text='',cls=''){
  const node=document.createElement(tag);
  node.textContent=text;node.className=cls;parent.append(node);return node;
}
function action(label,fn,primary=false,parent=detail){
  const b=el(parent,'button',label,'action'+(primary?' primary':''));
  b.type='button';b.onclick=fn;return b;
}
function row(parent,label,icon,fn){
  const b=el(parent,'button','','cr-v07-row');
  const pict=el(b,'span','','cr-v07-icon');pict.setAttribute('aria-hidden','true');
  pict.innerHTML='<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+icons[icon]+'</svg>';
  el(b,'span',label,'cr-v07-label');
  el(b,'span','›','cr-v07-chevron').setAttribute('aria-hidden','true');
  b.onclick=fn;
}
function field(parent,label,type,value,attrs={}){
  const wrap=el(parent,'label',label);
  const input=el(wrap,'input');input.type=type;
  Object.assign(input,{value,required:true,...attrs});return input;
}
function select(parent,label,options,value){
  const input=el(el(parent,'label',label),'select');
  for(const [key,name] of Object.entries(options))input.add(new Option(name,key));
  input.value=value;return input;
}
function submit(form,label,fn){
  const b=el(form,'button',label,'action primary');b.type='submit';
  form.onsubmit=e=>{e.preventDefault();fn(b)};
}
function link(text,href){
  const a=el(detail,'a',text);a.href=href;return a;
}
const note=text=>el(detail,'p',text);
const title=text=>el(detail,'h3',text);
const groups=[
  ['Everyday',[['alerts','My alerts','bell'],['vehicles','My vehicles','car'],['saved','My favourites','pin']]],
  ['App',[['country','Country · 🇬🇧 United Kingdom','map'],['prefs','Preferences','settings']]],
  ['Account & support',[['account','My account','user'],['install','Install CarburantRadar','download'],['help','Help & information','info']]]
];
const labels={home:'Menu',savings:'How savings are calculated',about:'About CarburantRadar',privacy:'Privacy',legal:'Legal information',guide:'How to use the app',contact:'Contact',place:'Save a place'};
let page='home',app;
for(const [heading,entries] of groups){
  const group=el(home,'section','','cr-menu-group');el(group,'h2',heading);
  for(const [key,label,icon] of entries){labels[key]=label;row(group,label,icon,()=>show(key))}
}
function show(key){
  page=key;
  const root=key==='home';
  $('menuTitle').textContent=labels[key];
  $('menuBack').hidden=root;
  home.inert=!root;detail.inert=root;
  panel.classList.toggle('cr-v07-detail',!root);
  detail.replaceChildren();
  if(!root){pages[key]();detail.scrollTop=0}
  if(!panel.open)panel.showModal();
  $(root?'menuClose':'menuBack').focus({preventScroll:true});
}
function back(){
  if(page==='home')panel.close();
  else show(['guide','about','privacy','contact','savings','legal'].includes(page)?'help':'home');
}
$('menuBack').onclick=back;
$('menuClose').onclick=()=>panel.close();
panel.oncancel=e=>{e.preventDefault();back()};
panel.onclick=e=>{if(e.target===panel&&e.clientX<panel.getBoundingClientRect().left)panel.close()};
panel.onclose=()=>detail.replaceChildren();
$('menuOpen').onclick=()=>show('home');

function setValues(values){
  for(const [key,value] of Object.entries(values))$(key).value=value;
  $('alertPrice').value=opt.targets[$('fuel').value]||'';
  app.save();app.reset();refreshNotice();
}
export function navURL(station,fallback){
  return opt.navigation==='waze'?'https://www.waze.com/ul?ll='+station.lat+','+station.lon+'&navigate=yes':fallback;
}
export function connectMenu(api){
  app=api;
  if($('alertPrice').value&&!Object.keys(opt.targets).length)opt.targets[$('fuel').value]=$('alertPrice').value;
  $('alertPrice').value=opt.targets[$('fuel').value]||'';
  $('fuel').addEventListener('change',()=>setValues({}));
  $('alertPrice').addEventListener('change',()=>{
    opt.targets[$('fuel').value]=$('alertPrice').value;persist();refreshNotice();
  });
  const button=document.createElement('button');button.id='saveArea';button.textContent='☆ Save this area';button.hidden=true;
  button.onclick=()=>show('place');$('summary').after(button);
  const notice=document.createElement('button');notice.id='priceNotice';notice.hidden=true;
  notice.onclick=()=>show('alerts');$('message').after(notice);
}
function storedStations(){
  return app.stations().filter(s=>app.favourites.has(s.id));
}
function refreshNotice(){
  const notice=$('priceNotice');
  const n=storedStations().filter(s=>Object.entries(s.prices).some(([k,p])=>p.ticks<=Number(opt.targets[k])*10&&Date.now()-p.time<=30*86400000)).length;
  notice.hidden=!n;
  notice.textContent=n+' favourite station'+(n===1?' meets':'s meet')+' your target · View alerts';
}
export function recordPrices(){
  const day=new Date().toISOString().slice(0,10);
  for(const id of Object.keys(opt.history))if(!app.favourites.has(id))delete opt.history[id];
  for(const s of storedStations()){
    const points=opt.history[s.id]||[];
    const values=Object.fromEntries(Object.entries(s.prices).map(([code,p])=>[code,p.ticks]));
    opt.history[s.id]=[...points.filter(p=>p.day!==day),{day,values}].slice(-30);
  }
  persist();refreshNotice();
  if(panel.open&&page==='saved')show('saved');
}
function vehicles(edit=-1){
  const items=opt.vehicles;
  for(const [i,v] of items.entries()){
    const box=el(detail,'div','','item');
    el(box,'strong',v.name+(opt.active===v.id?' · Selected':''));
    el(box,'p',fuels[v.fuel]+' · '+v.litres+' L · '+v.mpg+' mpg');
    action('Use vehicle',()=>{
      opt.active=v.id;persist();setValues({fuel:v.fuel,litres:v.litres,mpg:v.mpg});show('vehicles');
    },false,box);
    action('Edit',()=>{detail.replaceChildren();vehicles(i);detail.querySelector('input').focus()},false,box);
    action('Remove',()=>{
      if(opt.active===v.id)delete opt.active;
      items.splice(i,1);persist();show('vehicles');
    },false,box);
  }
  const v=items[edit]||{};
  title(edit<0?'Add a vehicle':'Edit vehicle');
  const form=el(detail,'form');
  const name=field(form,'Vehicle name','text',v.name||'',{maxLength:40,pattern:'.*\\S.*'});
  const fuel=select(form,'Fuel type',fuels,v.fuel||$('fuel').value);
  const litres=field(form,'Usual fill (litres)','number',v.litres||$('litres').value,{min:1,max:200});
  const mpg=field(form,'Fuel economy (UK mpg)','number',v.mpg||$('mpg').value,{min:5,max:200,step:0.1});
  submit(form,'Save and use',()=>{
    const entry={id:v.id||crypto.randomUUID(),name:name.value.trim(),fuel:fuel.value,litres:litres.value,mpg:mpg.value};
    items[edit<0?items.length:edit]=entry;opt.active=entry.id;persist();
    setValues({fuel:entry.fuel,litres:entry.litres,mpg:entry.mpg});show('vehicles');
  });
}
function openArea(s){
  panel.close();app.area({lat:s.lat,lon:s.lon,label:s.name});
}
function place(){
  const centre=app.centre();
  if(!centre){note('Search an area first.');return}
  const form=el(detail,'form');
  const name=field(form,'Place name','text',(centre.label||'').slice(0,60),{maxLength:60,pattern:'.*\\S.*'});
  submit(form,'Save place',()=>{
    opt.places.push({name:name.value.trim(),lat:centre.lat,lon:centre.lon});persist();show('saved');
  });
}
function saved(){
  title('Saved places');
  if(!opt.places.length)note('After a location search, choose Save this area.');
  for(const [i,p] of opt.places.entries()){
    const box=el(detail,'div','','item');
    el(box,'strong',p.name);el(box,'br');
    action('Search nearby',()=>openArea(p),false,box);
    action('Remove',()=>{opt.places.splice(i,1);persist();show('saved')},false,box);
  }
  title('Favourite stations');
  if(!app.favourites.size)note('Tap ☆ Save on a station to keep it here.');
  else action('Compare favourites',()=>{panel.close();app.onlySaved()},true);
  const stations=storedStations();
  if(app.favourites.size>stations.length)note('Some saved stations are not in the current data.');
  for(const station of stations){
    const box=el(detail,'div','','item');
    el(box,'strong',station.name);el(box,'p',station.address);
    const fuel=$('fuel').value;
    const points=(opt.history[station.id]||[]).filter(p=>p.values[fuel]);
    if(points.length){
      const history=el(box,'details');
      el(history,'summary',fuels[fuel]+' · '+price(points.at(-1).values[fuel]));
      el(history,'small','Daily observations while using this device');
      for(const point of points.reverse())el(history,'p',point.day+' · '+price(point.values[fuel]));
    }
    action('Search nearby',()=>openArea(station),false,box);
    action('Remove',()=>{app.favourites.delete(station.id);app.save();app.reset();recordPrices()},false,box);
  }
}
function alerts(){
  note('Set a maximum price per litre for each fuel. Matching stations are highlighted in results. Saved stations are checked each time prices load while the app is open.');
  const form=el(detail,'form'),inputs={};
  for(const [code,label] of Object.entries(fuels)){
    inputs[code]=field(form,label+' (p/L)','number',opt.targets[code]||'',{min:50,max:400,step:0.1,required:false,placeholder:'Off'});
  }
  submit(form,'Save alerts',()=>{
    for(const code of Object.keys(inputs))opt.targets[code]=inputs[code].value;
    persist();setValues({});show('alerts');note('Alerts saved on this device.');
  });
  action('Turn off all alerts',()=>{opt.targets={};persist();setValues({});show('alerts')});
  title('Matches at favourite stations');
  let matches=0;
  for(const s of storedStations())for(const [code,p] of Object.entries(s.prices)){
    if(p.ticks<=Number(opt.targets[code])*10&&Date.now()-p.time<=30*86400000){
      matches++;action(s.name+' · '+fuels[code]+' · '+price(p.ticks),()=>{setValues({fuel:code});openArea(s)});
    }
  }
  if(!matches)note('No matching favourite stations right now.');
}
function country(){
  for(const [code,label] of Object.entries({france:'🇫🇷 France',espagne:'🇪🇸 Spain',italie:'🇮🇹 Italy',uk:'🇬🇧 United Kingdom'})){
    const b=action(label,()=>{
      if(code==='uk'){panel.close();return}
      try{localStorage.setItem('cr_pays',code)}catch{}
      location.assign('../'+code+'/');
    });
    b.setAttribute('aria-pressed',String(code==='uk'));
  }
  const linkHome=link('Country selection','../');
  linkHome.onclick=()=>{try{localStorage.removeItem('cr_pays')}catch{}};
}
function prefs(){
  const theme=select(detail,'Appearance',{system:'System',dark:'Dark',light:'Light'},opt.theme);
  theme.onchange=()=>{opt.theme=theme.value;applyTheme();persist()};
  const nav=select(detail,'Directions',{maps:'Google Maps',waze:'Waze'},opt.navigation);
  nav.onchange=()=>{opt.navigation=nav.value;persist();app.reset()};
  note('Journeys with a stop use Google Maps to keep both the station and destination.');
  const fuel=select(detail,'Preferred fuel',fuels,$('fuel').value);
  fuel.onchange=()=>setValues({fuel:fuel.value});
  const radius=select(detail,'Search radius',Object.fromEntries(Array.from($('radius').options,o=>[o.value,o.text])),$('radius').value);
  radius.onchange=()=>setValues({radius:radius.value});
  action('All filters',()=>{panel.close();$('filters').showModal()});
}
function install(){
  if(matchMedia('(display-mode: standalone)').matches||navigator.standalone){
    note('You are already using the installed app.');return;
  }
  if(installEvent)action('Install now',async b=>{
    const prompt=installEvent;installEvent=null;b.disabled=true;
    try{await prompt.prompt();const choice=await prompt.userChoice;
      b.textContent=choice.outcome==='accepted'?'Installation requested':'Installation cancelled';
    }catch{b.textContent='Use your browser menu to install'}
  },true);
  title('Android');note('Open this page in Chrome. Tap ⋮, then Add to Home screen or Install app.');
  title('iPhone and iPad');note('Open this page in Safari. Tap Share, then Add to Home Screen and Add.');
  title('Computer');note('In Chrome or Edge, use the install icon in the address bar if available.');
}
const api='https://carburant-proxy.emilienzabukovec09.workers.dev';
async function requestAccount(path,body){
  const res=await fetch(api+path,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(body),cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(18000)});
  const result=await res.json();
  if(!res.ok||!result.ok)throw Error('Request failed');
  return result;
}
function account(mode='login'){
  detail.replaceChildren();
  note('Use your CarburantRadar account across countries. UK vehicles, favourites, places and alerts stay on this device, including after sign-out.');
  let token,email;
  try{token=localStorage.getItem('cr_account_token');email=localStorage.getItem('cr_account_email')}
  catch{note('Allow site storage to use your account.');return}
  if(token){
    title('Signed in');note(email||'CarburantRadar');
    action('Sign out',async b=>{
      b.disabled=true;
      localStorage.removeItem('cr_account_token');localStorage.removeItem('cr_account_email');
      account();
      try{await requestAccount('/logout',{token})}catch{
        if(panel.open&&page==='account')note('Signed out here. Server sign-out could not be confirmed.');
      }
    });
    return;
  }
  const create=mode==='register';
  const form=el(detail,'form');
  const user=field(form,'Email','email','',{autocomplete:'username'});
  const password=field(form,'Password','password','',{autocomplete:create?'new-password':'current-password',minLength:create?8:1});
  const confirm=create?field(form,'Confirm password','password','',{autocomplete:'new-password',minLength:8}):null;
  if(create)note('Use at least eight characters.');
  const message=el(form,'p');message.setAttribute('role','status');
  submit(form,create?'Create account':'Sign in',async b=>{
    if(create&&password.value!==confirm.value){message.textContent='Passwords do not match.';return}
    const email=user.value.trim();
    const body={email,password:password.value};
    if(create)body.data={favs:{},names:{},reps:[],prefs:{}};
    b.disabled=true;message.textContent='Please wait…';
    try{
      const data=await requestAccount(create?'/register':'/login',body);
      if(!form.isConnected)return;
      if(!data.token){message.textContent='Check your email for the next step.';return}
      localStorage.setItem('cr_account_token',data.token);
      localStorage.setItem('cr_account_email',email);
      window.dispatchEvent(new Event('cr-activity-sign-in'));account();
    }catch{
      message.textContent=create?'Unable to create the account. Check the email or try signing in.':'Unable to sign in. Check your email, password and connection.';
    }finally{b.disabled=false;password.value='';if(confirm)confirm.value=''}
  });
  action(create?'Already registered? Sign in':'Create account',()=>account(create?'login':'register'));
  action('Contact support',()=>show('contact'));
}
function help(){
  for(const [key,icon] of [['guide','map'],['savings','coins'],['about','info'],['legal','file'],['privacy','lock'],['contact','mail']]){
    row(detail,labels[key],icon,()=>show(key));
  }
}
function guide(){
  title('Radar');note('Tap Near me or enter a postcode. Search area centres the results. Use Filters to choose a fuel and radius. Cheapest compares pump prices and Nearest compares straight-line distances.');
  title('Map');note('Search first, then open Map. Tap a price to see the address and directions. The first 60 results have markers.');
  title('Journey');note('Enter a destination and an optional starting point. Leave the start blank to use GPS. Choose the distance from the route in Filters. Check the actual detour before driving.');
  title('Analysis');note('Compare average prices at matching stations. Save a station to build a local record of its prices in My favourites.');
}
function savings(){
  note('The difference in pounds is the price gap in pence per litre multiplied by litres and divided by 100. At 141.7p/L and 152.9p/L, the difference for 50 litres is £5.60.');
  note('Including drive adds an estimate for a return trip. It uses twice the straight-line distance, UK miles per gallon, 4.54609 litres per UK gallon and the station’s pump price. Check the road distance before travelling.');
}
function about(){
  note('CarburantRadar compares reported fuel prices in France, Spain, Italy and the United Kingdom. The UK edition uses the Fuel Finder CSV via a public archive. Prices can change before your visit.');
  note('UK prices unchanged for more than 30 days are hidden by default. Change this in Filters.');
  link('Fuel Finder on GOV.UK','https://www.gov.uk/guidance/access-the-latest-fuel-prices-and-forecourt-data-via-api-or-email');
  link('Public CSV archive','https://github.com/matthewgall/fuelfinder-archive');
}
function legal(){
  note('CarburantRadar is published by Emilien Zabukovec and hosted by GitHub Pages, GitHub, Inc., 88 Colin P Kelly Jr St, San Francisco, CA 94107, USA.');
  note('Contains public sector information licensed under the Open Government Licence v3.0. Maps and address data © OpenStreetMap contributors.');
  link('Open Government Licence','https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/');
  link('OpenStreetMap copyright','https://www.openstreetmap.org/copyright');
  link('Contact the publisher','mailto:CarburantRadar@gmail.com');
}
function privacy(){
  note('UK preferences, vehicle details, saved places, favourite station identifiers, up to 30 price observations per saved station and alerts are stored in this browser. You can remove entries in the menu or clear site data in your browser.');
  note('Near me uses your location with permission. The map requests tiles from OpenStreetMap. Address search may send text to Nominatim. Journey sends coordinates to routing services. Directions open Google Maps or Waze.');
  note('Sign-in sends your details to the CarburantRadar account service. The browser stores your email and session token until sign-out. This UK page does not upload your local favourites.');
}
function contact(){
  note('For support or to report an incorrect station, include its public name and postcode. Never send a password or sign-in code.');
  link('CarburantRadar@gmail.com','mailto:CarburantRadar@gmail.com?subject=CarburantRadar%20UK');
}
const pages={country,vehicles,saved,alerts,place,prefs,install,account,help,guide,savings,about,legal,privacy,contact};
