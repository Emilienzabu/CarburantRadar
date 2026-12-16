(function(){
const text = ({
  es: {menu:'Menú', back:'Volver', close:'Cerrar', account:'Cuenta', places:'Lugares y favoritos', settings:'Vehículos y ajustes', alerts:'Mis alertas', help:'Ayuda e información', install:'Instalar la aplicación', credits:'Mis créditos', configure:'Configurar alertas', section:'Sección'},
  it: {menu:'Menu', back:'Indietro', close:'Chiudi', account:'Account', places:'Luoghi e preferiti', settings:'Veicoli e impostazioni', alerts:'I miei avvisi', help:'Aiuto e informazioni', install:'Installa l’app', credits:'I miei crediti', configure:'Configura avvisi', section:'Sezione'},
})[document.documentElement.lang] || {menu:'Menu', back:'Retour', close:'Fermer', account:'Compte', places:'Lieux et favoris', settings:'Véhicules et réglages', alerts:'Mes alertes', help:'Aide et informations', install:'Télécharger l’application', credits:'Mes crédits', configure:'Configurer les alertes', section:'Rubrique'};
function init(){
 var side=document.getElementById('sideMenu');if(!side||document.getElementById('crV07Head'))return;
 var groups={};side.querySelectorAll('.menu-tab-group').forEach(function(g){var k=g.dataset.tab;(groups[k]||(groups[k]=[])).push(g)});
 var header=document.createElement('div');header.id='crV07Head';header.innerHTML='<button id="crV07Back" aria-label="'+text.back+'" style="display:none">‹</button><strong id="crV07Title">'+text.menu+'</strong><button id="crV07Close" aria-label="'+text.close+'">×</button>';
 var view=document.createElement('div');view.id='crV07Viewport';var main=document.createElement('div');main.id='crV07Main';var detail=document.createElement('div');detail.id='crV07Detail';view.append(main,detail);side.prepend(view);side.prepend(header);
 var stash=document.createElement('div');stash.id='crV07Stash';stash.hidden=true;stash.style.display='none';side.append(stash);var openedSub=null;
 function clearDetail(){if(openedSub){openedSub.a.after(openedSub.body);openedSub=null}Array.from(detail.children).forEach(function(c){if(c.classList.contains('cr-v07-row'))c.remove();else if(c.classList.contains('cr-v07-section')){while(c.firstChild)stash.appendChild(c.firstChild);c.remove()}else stash.appendChild(c)})}
 var items=[['compte',text.account,'♙'],['lieux',text.places,'⌖'],['perso',text.settings,'⚙'],['alertes',text.alerts,ic('bell','19px')],['infos',text.help,'ⓘ']];
 function row(label,icon,action){var b=document.createElement('button');b.type='button';b.className='cr-v07-row';b.innerHTML='<span class="cr-v07-icon" aria-hidden="true">'+icon+'</span><span class="cr-v07-label"></span><span class="cr-v07-chevron" aria-hidden="true">›</span>';b.querySelector('.cr-v07-label').textContent=label;b.onclick=action;return b}
 var current='',sub='',moneyLinks=null;function setHead(t,back){document.getElementById('crV07Title').textContent=t;document.getElementById('crV07Back').style.display=back?'':'none'}
 function home(){current='';sub='';side.classList.remove('cr-v07-detail');setHead(text.menu,false)}
 function section(key){current=key;sub='';clearDetail();setHead(items.find(function(x){return x[0]===key})[1],true);side.classList.add('cr-v07-detail');detail.scrollTop=0;
  if(key==='alertes'){
    var holder=document.createElement('div');
    holder.className='cr-v07-section';
    (groups.compte||[]).filter(function(g){return !!g.querySelector('#alertAcc')}).forEach(function(g){holder.append(g)});
    detail.append(holder,row(text.configure,'⚙',activateAlert));
    return;
  }
  var gs=(groups[key]||[]).filter(function(g){return !g.querySelector('#alertAcc')});if(key==='compte'){gs.forEach(function(g){var h=document.createElement('div');h.className='cr-v07-section';h.append(g);detail.append(h)});if(moneyLinks&&document.documentElement.lang==='fr'){detail.append(row('CarburantRadar Plus',ic('star','19px'),function(){moneyLinks('plus','compte')}),row(text.credits,ic('coins','19px'),function(){moneyLinks('credits','compte')}))}else if(moneyLinks){detail.append(row(text.credits,ic('coins','19px'),function(){moneyLinks('credits','compte')}))}return}
  if(key==='perso'){gs.forEach(function(g){var h=document.createElement('div');h.className='cr-v07-section';h.append(g);detail.append(h)});return}
  gs.forEach(function(g){var accs=Array.from(g.querySelectorAll(':scope > .acc-header'));if(accs.length){accs.forEach(function(a){var body=a.nextElementSibling;detail.append(row(a.querySelector('.acc-title')?.textContent.trim()||text.section,'•',function(){sub=a.querySelector('.acc-title')?.textContent.trim()||text.section;clearDetail();openedSub={a:a,body:body};var h=document.createElement('div');h.className='cr-v07-section';h.append(body);detail.append(h);setHead(sub,true)}))})}else{var h=document.createElement('div');h.className='cr-v07-section';h.append(g);detail.append(h)}})
 }
 items.forEach(function(x){main.append(row(x[1],x[2],function(){
   if(x[0]==='alertes'&&hasManagedAlerts())moneyLinks('alertes-plus',true);
   else section(x[0]);
 }))});var install=row(text.install,'↓',function(){if(typeof installerApp==='function')installerApp()});install.id='crV07Install';install.style.marginTop='0';main.append(install);
 function hasManagedAlerts(){return moneyLinks&&(document.documentElement.lang!=='fr'||window.CR_PLUS_PREVIEW||Array.isArray(window.crPlusAccess?.status()?.alerts));}
 window.crRegisterPlus=function(open){moneyLinks=open};
 if(window.crInternationalMoney)window.crRegisterPlus(window.crInternationalMoney);
 document.getElementById('crV07Back').onclick=function(){if(sub){section(current)}else home()};document.getElementById('crV07Close').onclick=function(){closeMenu()};
 var oldOpen=window.openMenu;window.openMenu=function(key){
   if(oldOpen)oldOpen();
   if(key)section(key);else home();
   install.style.display=typeof estEnModeStandalone==='function'&&estEnModeStandalone()?'none':'';
 };
 var oldClose=window.closeMenu;window.closeMenu=function(){if(oldClose)oldClose();home()};
 window.crOpenAlertSettings=function(){
   if(hasManagedAlerts())moneyLinks('alertes-plus');
   else window.openMenu('alertes');
 };
 document.querySelectorAll('.nav-bar .nav-btn').forEach(function(b){b.addEventListener('click',function(){if(side.classList.contains('on'))window.closeMenu()},true)});
 function mapHeight(){var nav=document.querySelector('.nav-bar'),head=document.querySelector('header');if(!nav||!head)return;var h=Math.max(150,Math.round(window.innerHeight-head.getBoundingClientRect().bottom));document.documentElement.style.setProperty('--cr-v07-map-height',h+'px');if(window.map&&typeof map.invalidateSize==='function')setTimeout(function(){map.invalidateSize()},80)}
 window.addEventListener('resize',mapHeight);if(window.ResizeObserver){new ResizeObserver(mapHeight).observe(document.querySelector('.nav-bar'))}setTimeout(mapHeight,80);
 var sel=document.documentElement.lang==='fr'&&document.getElementById('alertSeuil');if(sel){var V=[2,3,5,8];sel.innerHTML=V.map(function(n){return '<option value="'+n+'">-'+n+'%</option>'}).join('');sel.value='3';var wrap=document.createElement('div');wrap.innerHTML='<div style="font-size:12px;margin-bottom:5px">Seuil : <span id="crV07AlertValue">3 %</span></div><input type="range" id="crV07AlertRange" min="0" max="3" step="1" value="1" aria-label="Seuil des alertes en pourcentage"><div id="crV07AlertEnds"><span>2 % · Plus d’alertes</span><span>8 % · Très rares</span></div><div id="crV07AlertFrequency" style="font-size:12px;margin:10px 0;color:var(--text-muted)">Équilibré</div>';sel.style.display='none';sel.parentNode.insertBefore(wrap,sel);var r=wrap.querySelector('input');function sync(v){v=Number(v);if(V.indexOf(v)<0)v=3;sel.value=String(v);r.value=String(V.indexOf(v));wrap.querySelector('#crV07AlertValue').textContent=v+' %';wrap.querySelector('#crV07AlertFrequency').textContent=({2:'Sensible',3:'Équilibré',5:'Sélectif',8:'Très sélectif'})[v]+' · fréquence indicative'}r.oninput=function(){sync(V[Number(r.value)])};sel.addEventListener('change',function(){sync(sel.value)});var modal=document.getElementById('alertModal');if(modal){new MutationObserver(function(){if(modal.classList.contains('on'))sync(sel.value)}).observe(modal,{attributes:true,attributeFilter:['class']})}}
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
