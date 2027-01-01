// Une ancienne page ouverte peut ne pas encore contenir le drapeau d'accès gratuit.
if (window.CR_ACCOUNT_MIGRATION && window.CR_FREE_ACCESS === undefined) window.CR_FREE_ACCESS = true;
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
 const translations = {
   fr:['Au quotidien','Application','Compte et assistance','Mes véhicules','Mes favoris','Pays','Préférences','Mon compte','Installer CarburantRadar','Calcul des économies','Apparence','Système','Clair','Sombre','Carburant préféré','Actions'],
   es:['Uso diario','Aplicación','Cuenta y ayuda','Mis vehículos','Mis favoritos','País','Preferencias','Mi cuenta','Instalar CarburantRadar','Cálculo del ahorro','Apariencia','Sistema','Claro','Oscuro','Combustible preferido','Acciones'],
   it:['Uso quotidiano','Applicazione','Account e assistenza','I miei veicoli','I miei preferiti','Paese','Preferenze','Il mio account','Installa CarburantRadar','Calcolo del risparmio','Aspetto','Sistema','Chiaro','Scuro','Carburante preferito','Azioni'],
 };
 const lang = document.documentElement.lang;
 const [daily,application,support,vehicles,favorites,countryLabel,preferences,account,installLabel,savings,appearance,system,light,dark,fuelLabel,actions] = translations[lang] || translations.fr;
 const sections = {compte:account,lieux:favorites,vehicules:vehicles,perso:preferences,pays:countryLabel,
   infos:text.help,alertes:text.alerts,economies:savings,theme:appearance,navigation:'Google Maps / Waze',carburant:fuelLabel};
 const country = document.getElementById('paysSwitch');
 if (country && !country.querySelector('[data-pays="uk"]')) {
   const uk = document.createElement('button');
   uk.type = 'button';
   uk.className = 'rb';
   uk.dataset.pays = 'uk';
   uk.textContent = '🇬🇧 ' + ({fr:'Royaume-Uni',es:'Reino Unido',it:'Regno Unito'}[lang] || 'United Kingdom');
   uk.onclick = () => changerPays('uk');
   country.append(uk);
 }
 const countryKey = {fr:'france',es:'espagne',it:'italie'}[lang];
 const settings = document.getElementById('settingsAcc');
 const fuelButtons = [...settings.querySelectorAll('[data-f]')];
 const savingsCard = [...settings.querySelectorAll('.side-item')].at(-1);
 const placements = new Map();
 let current = '', parentSection = '', moneyLinks;
 function restore() {
   for (const [node,marker] of placements) marker.replaceWith(node);
   placements.clear();
   detail.replaceChildren();
 }
 function mount(node) {
   if (!node) return;
   const marker = document.createComment('menu placement');
   node.before(marker);
   placements.set(node,marker);
   const panel = document.createElement('div');
   panel.className = 'cr-v07-section';
   panel.append(node);
   detail.append(panel);
 }
 function row(label,glyph,action) {
   const button = document.createElement('button');
   button.type = 'button';
   button.className = 'cr-v07-row';
   button.innerHTML = '<span class="cr-v07-icon" aria-hidden="true">'+ic(glyph,'19px')+'</span><span class="cr-v07-label"></span><span class="cr-v07-chevron" aria-hidden="true">›</span>';
   button.querySelector('.cr-v07-label').textContent=label;
   button.onclick=action;
   return button;
 }
 function choiceList(labels,selected,choose) {
   const panel=document.createElement('div');
   panel.className='cr-menu-choices';
   panel.style.setProperty('--columns',Math.min(3,labels.length));
   const marker=document.createElement('i');
   marker.setAttribute('aria-hidden','true');
   panel.append(marker);
   const options=labels.map((label,index)=>{
     const button=document.createElement('button');
     button.type='button';
     button.textContent=label;
     button.setAttribute('aria-pressed',String(index===selected));
     button.onclick=()=>{
       for (const option of options) option.setAttribute('aria-pressed',String(option===button));
       align();
       choose(index);
     };
     panel.append(button);
     return button;
   });
   function align() {
     const button=options.find(option=>option.getAttribute('aria-pressed')==='true');
     if(!button)return;
     Object.assign(marker.style,{width:button.offsetWidth+'px',height:button.offsetHeight+'px',
       transform:'translate('+button.offsetLeft+'px,'+button.offsetTop+'px)'});
   }
   detail.append(panel);
   requestAnimationFrame(align);
 }
 const colorScheme=matchMedia('(prefers-color-scheme: dark)');
 const themeModeKey='cr_theme_mode';
 const applySystemTheme=()=>{if(localStorage.getItem(themeModeKey)==='system')toggleTheme(colorScheme.matches)};
 colorScheme.addEventListener?.('change',applySystemTheme);
 applySystemTheme();
 function setHead(title,back) {
   document.getElementById('crV07Title').textContent=title;
   document.getElementById('crV07Back').style.display=back?'':'none';
   main.inert=back;
   detail.inert=!back;
 }
 function home() {
   current=parentSection='';
   restore();
   side.classList.remove('cr-v07-detail');
   setHead(text.menu,false);
 }
 function section(key,parent='') {
   restore();
   current=key;
   parentSection=parent;
   setHead(sections[key],true);
   side.classList.add('cr-v07-detail');
   detail.scrollTop=0;
   if (key==='vehicules') {
     window.crRenderVehicles?.();
     mount(document.getElementById('crVehiclesCard'));
   }
   if (key==='compte') (groups.compte||[]).filter(group=>!group.querySelector('#alertAcc')).forEach(mount);
   if (key==='alertes') {
     mount(document.getElementById('alertAcc'));
     detail.append(row(text.configure,'settings',()=>activateAlert()));
   }
   if (key==='lieux') {
     for (const group of groups.lieux||[]) for (const heading of group.querySelectorAll(':scope > .acc-header')) {
       const label=heading.querySelector('.acc-title').textContent.trim();
       detail.append(row(label,'pin',()=>{
         restore();
         current='lieux';
         parentSection='lieux';
         setHead(label,true);
         mount(heading.nextElementSibling);
       }));
     }
   }
   if (key==='infos') {
     const help = document.getElementById('aboutAcc');
     const button = document.createElement('button');
     button.type = 'button';
     button.className = 'side-item cr-menu-savings';
     button.innerHTML = ic('chart','14px');
     button.append(' ' + savings);
     button.onclick = () => section('economies','infos');
     mount(help);
     help.after(button);
   }
   if (key==='economies') mount(savingsCard);
   if (key==='perso') for (const [name,glyph] of [['theme','settings'],['navigation','compass'],['carburant','fuel']]) {
     detail.append(row(sections[name],glyph,()=>section(name,'perso')));
   }
   if (key==='theme') {
     const saved=localStorage.getItem(themeModeKey);
     const selected=saved==='system'?0:localStorage.getItem('cr_theme')==='light'?1:2;
     choiceList([system,light,dark],selected,index=>{
       localStorage.setItem(themeModeKey,index===0?'system':index===1?'light':'dark');
       toggleTheme(index===0?colorScheme.matches:index===2);
     });
   }
   if (key==='navigation') choiceList(['Google Maps','Waze'],getNavPref()==='waze'?1:0,index=>{
     document.getElementById('navToggle').checked=index===1;
     toggleNavPreference(index===1);
   });
   if (key==='carburant') choiceList(fuelButtons.map(button=>button.textContent.trim()),
     Math.max(0,fuelButtons.findIndex(button=>button.dataset.f===fu)),index=>setPreferredFuel(fuelButtons[index]));
   if (key==='pays') {
     const options=[...country.querySelectorAll('button')];
     choiceList(options.map(button=>button.textContent.trim()),options.findIndex(button=>button.dataset.pays===countryKey),
       index=>{
         const destination=options[index].dataset.pays;
         if(destination===countryKey)return;
         detail.querySelectorAll('.cr-menu-choices button').forEach(button=>{button.disabled=true});
         setTimeout(()=>changerPays(destination),matchMedia('(prefers-reduced-motion: reduce)').matches?0:230);
       });
   }
 }
 function group(title,...buttons) {
   const section=document.createElement('section');
   section.className='cr-menu-group';
   const label=document.createElement('h2');
   label.textContent=title;
   section.append(label,...buttons);
   main.append(section);
 }
 const shortcuts=document.createElement('div');
 shortcuts.className='cr-menu-shortcuts';
 const credits=row(text.credits,'coins',()=>moneyLinks?.('credits',true));
 const plus=row('CarburantRadar Plus','star',()=>moneyLinks?.('plus',true));
 if(window.CR_FREE_ACCESS){
   plus.querySelector('.cr-v07-label').textContent='Codes cadeaux';
   if(lang==='fr')shortcuts.append(plus);
 }else shortcuts.append(credits,plus);
 if(shortcuts.childElementCount)main.append(shortcuts);
 plus.hidden=lang!=='fr';
 window.crRegisterPlus=function(open){moneyLinks=open};
 if(window.crInternationalMoney)window.crRegisterPlus(window.crInternationalMoney);
 window.crOpenAlertSettings=function(){
   if(moneyLinks)moneyLinks('alertes-plus',true);
   else window.openMenu('alertes');
 };
 group(daily,row(text.alerts,'bell',window.crOpenAlertSettings),row(vehicles,'car',()=>section('vehicules')),row(favorites,'pin',()=>section('lieux')));
 const countryName=country.querySelector('[data-pays='+countryKey+']')?.textContent.trim();
 group(application,row(countryName?countryLabel+' · '+countryName:countryLabel,'map',()=>section('pays')),row(preferences,'settings',()=>section('perso')));
 const install=row(installLabel,'download',()=>installerApp());
 install.id='crV07Install';
 group(support,row(account,'user',()=>section('compte')),install,row(text.help,'info',()=>section('infos')));
 document.getElementById('crV07Back').onclick=()=>parentSection?section(parentSection):home();
 document.getElementById('crV07Close').onclick=()=>closeMenu();
 const oldOpen=window.openMenu;
 window.openMenu=function(key){
   oldOpen();
   applySystemTheme();
   if(Object.hasOwn(sections,key))section(key);else home();
   install.hidden=typeof estEnModeStandalone==='function'&&estEnModeStandalone();
 };
 const oldClose=window.closeMenu;
 window.closeMenu=function(){oldClose();home()};
 home();
 window.crMenuActionDisclosure=function(label,controls){
   const disclosure=document.createElement('details');
   disclosure.className='cr-saved-actions';
   const summary=document.createElement('summary');
   summary.setAttribute('aria-label',actions+' · '+label);
   summary.textContent='⋯';
   controls.classList.add('cr-saved-options');
   disclosure.append(summary,controls);
   return disclosure;
 };
 for(const [render,id] of [['renderFavList','favList'],['renderRepList','repList'],['renderDestFavList','destFavList']]){
   const original=window[render];
   if(typeof original!=='function')continue;
   window[render]=function(){
     original.apply(this,arguments);
     const labels={fr:['Supprimer','Rechercher ici'],es:['Eliminar','Buscar aquí'],it:['Elimina','Cerca qui']}[lang];
     for(const item of document.querySelectorAll('#'+id+' .side-item-row')){
       const buttons=[...item.querySelectorAll('.del-btn')];
       if(!buttons.length)continue;
       const controls=document.createElement('div');
       for(const button of buttons){
         const wrapper=button.parentElement;
         button.textContent=labels[Number(button.getAttribute('onclick')?.startsWith('rechercherDepuisRepere'))];
         controls.append(button);
         if(wrapper!==item&&!wrapper.childElementCount)wrapper.remove();
       }
       item.append(window.crMenuActionDisclosure(item.querySelector('.side-item-name').textContent.trim(),controls));
     }
   };
 }
 window.crMenuItemActions=function(label,controls){
   return '<details class="cr-saved-actions"><summary aria-label="'+echapperHTML(actions+' · '+label)+'">⋯</summary><div class="cr-saved-options">'+controls+'</div></details>';
 };
 document.querySelectorAll('.nav-bar .nav-btn').forEach(function(b){b.addEventListener('click',function(){if(side.classList.contains('on'))window.closeMenu()},true)});
 function mapHeight(){var nav=document.querySelector('.nav-bar'),head=document.querySelector('header');if(!nav||!head)return;var h=Math.max(150,Math.round(window.innerHeight-head.getBoundingClientRect().bottom));document.documentElement.style.setProperty('--cr-v07-map-height',h+'px');if(window.map&&typeof map.invalidateSize==='function')setTimeout(function(){map.invalidateSize()},80)}
 window.addEventListener('resize',mapHeight);if(window.ResizeObserver){new ResizeObserver(mapHeight).observe(document.querySelector('.nav-bar'))}setTimeout(mapHeight,80);
 var sel=document.documentElement.lang==='fr'&&document.getElementById('alertSeuil');if(sel){var V=[2,3,5,8];sel.innerHTML=V.map(function(n){return '<option value="'+n+'">-'+n+'%</option>'}).join('');sel.value='3';var wrap=document.createElement('div');wrap.innerHTML='<div style="font-size:12px;margin-bottom:5px">Seuil : <span id="crV07AlertValue">3 %</span></div><input type="range" id="crV07AlertRange" min="0" max="3" step="1" value="1" aria-label="Seuil des alertes en pourcentage"><div id="crV07AlertEnds"><span>2 % · Plus d’alertes</span><span>8 % · Très rares</span></div><div id="crV07AlertFrequency" style="font-size:12px;margin:10px 0;color:var(--text-muted)">Équilibré</div>';sel.style.display='none';sel.parentNode.insertBefore(wrap,sel);var r=wrap.querySelector('input');function sync(v){v=Number(v);if(V.indexOf(v)<0)v=3;sel.value=String(v);r.value=String(V.indexOf(v));wrap.querySelector('#crV07AlertValue').textContent=v+' %';wrap.querySelector('#crV07AlertFrequency').textContent=({2:'Sensible',3:'Équilibré',5:'Sélectif',8:'Très sélectif'})[v]+' · fréquence indicative'}r.oninput=function(){sync(V[Number(r.value)])};sel.addEventListener('change',function(){sync(sel.value)});var modal=document.getElementById('alertModal');if(modal){new MutationObserver(function(){if(modal.classList.contains('on'))sync(sel.value)}).observe(modal,{attributes:true,attributeFilter:['class']})}}
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
