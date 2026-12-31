// Le temps influence l'ordre des arrêts, jamais le montant payé.
window.crCompareTrip = function (a, b) {
  const minutes = a.minutes - b.minutes;
  const difference = a.total - b.total + minutes / 4;
  return Math.abs(difference) < 1e-8 ? minutes || a.total - b.total : difference;
};

(() => {
  const language = document.documentElement.lang;
  const labels = {
    fr: ['Plus rapide','Moins cher','Filtres','Fermer','Repères enregistrés','Quantité à acheter','Plein','à acheter','Pour un calcul plus précis, ajuste le curseur jusqu’à afficher environ le nombre de litres que tu prévois d’ajouter. Sur un réservoir de 50 L, 30 % correspond à 15 L. Pour « Plein », le calcul suppose qu’il reste 5 %.','Toutes les stations','Revenir à la recommandation','Infos station','Y aller','Analyser cette station','Renommer','Ajouter aux favoris','Retirer des favoris','À l’aller','Aller-retour inclus','Itinéraire indisponible','Comparer','de moins','de plus','Carburant','Trajet','Stations reçues','Coûts totaux calculés','Durées connues','Tri par prix au litre, hors trajet.','Durées indisponibles. Tri par coût total.'],
    es: ['Más rápida','Más barata','Filtros','Cerrar','Lugares guardados','Cantidad a repostar','Lleno','a repostar','Para un cálculo más preciso, ajusta el control hasta que indique aproximadamente los litros que vas a añadir. En un depósito de 50 L, el 30 % equivale a 15 L. Para «Lleno» se estima que queda un 5 %.','Todas las estaciones','Volver a la recomendación','Datos de la estación','Cómo llegar','Analizar esta estación','Cambiar nombre','Añadir a favoritos','Quitar de favoritos','Solo ida','Ida y vuelta incluidas','Ruta no disponible','Comparar','menos','más','Combustible','Trayecto','Estaciones recibidas','Costes totales calculados','Tiempos conocidos','Orden por precio por litro, sin trayecto.','Tiempos no disponibles. Orden por coste total.'],
    it: ['Più rapida','Più economica','Filtri','Chiudi','Luoghi salvati','Quantità da acquistare','Pieno','da acquistare','Per un calcolo più preciso, sposta il cursore fino a visualizzare circa i litri che intendi aggiungere. Con un serbatoio da 50 L, il 30 % equivale a 15 L. Per «Pieno» si stima un residuo del 5 %.','Tutti i distributori','Torna al suggerimento','Dettagli distributore','Indicazioni','Analizza questo distributore','Rinomina','Aggiungi ai preferiti','Rimuovi dai preferiti','Solo andata','Andata e ritorno inclusi','Percorso non disponibile','Confronta','in meno','in più','Carburante','Tragitto','Distributori ricevuti','Costi totali calcolati','Tempi disponibili','Ordine per prezzo al litro, viaggio escluso.','Tempi non disponibili. Ordine per costo totale.'],
  };
  const [fast,cheap,filters,close,saved,quantity,full,toBuy,help,allLabel,back,details,go,analysis,rename,
    addFavorite,removeFavorite,oneWay,roundTrip,noRoute,compare,less,more,fuel,trip,received,costCount,timeCount,priceOnly,costOnly] = labels[language] || labels.fr;
  const $ = id => document.getElementById(id);
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    return node;
  };
  const button = (text, action, cls) => {
    const node = el('button',cls,text);
    node.type = 'button';
    node.addEventListener('click',action);
    return node;
  };
  const currency = new Intl.NumberFormat(language,{style:'currency',currency:'EUR'});
  const decimals = new Intl.NumberFormat(language,{minimumFractionDigits:3,maximumFractionDigits:3});
  const volume = new Intl.NumberFormat(language,{maximumFractionDigits:2});
  const money = n => currency.format(n);
  const minutes = seconds => (Math.round(seconds/60)||'< 1')+' min';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const prefKey = key => 'cr_radar_' + language + '_' + key;
  function preference(key){
    try { return localStorage.getItem(prefKey(key)); } catch { return null; }
  }
  function remember(key,value){
    try { localStorage.setItem(prefKey(key),value); } catch {}
  }
  let mode = preference('mode')==='fast'?'fast':'cheap', fullList = false, comparing = false, sourceKey = '';
  let ready = false, litres, percentage, resultFuel, preview;
  const percent = () => Math.round((window.crFillFraction || .8)*100);
  window.crRadarLitres = vehicle => vehicle.reservoir*(percent()===100?95:percent())/100;
  const measured = n => Number.isFinite(n) && n >= 0;

  // A bounded two-way matrix keeps the price and travel time based on the same roads.
  const routes = new Map();
  let cooldown = 0;
  window.crRadarRouteBatch = async (osrm, query, rows) => {
    const coords = [[query.lon,query.lat],...rows.map(s=>[s.lon,s.lat])];
    const indexes = coords.map((_,i)=>i).join(';');
    const url = osrm+coords.map(pair=>pair.join(',')).join(';')+
      '?annotations=duration,distance&sources='+indexes+'&destinations='+indexes;
    let data = routes.get(url);
    if (!data || Date.now()-data.time>300000) {
      if (Date.now()<cooldown) return false;
      const response = await fetch(url,{signal:AbortSignal.timeout(8000)});
      if (response.status===429) { cooldown=Date.now()+60000;return false; }
      if (!response.ok) return false;
      const matrix = await response.json();
      if (matrix.code!=='Ok'||!Array.isArray(matrix.distances)||!Array.isArray(matrix.durations)) return false;
      data={matrix,time:Date.now()};
      routes.set(url,data);
      if(routes.size>60) routes.delete(routes.keys().next().value);
    }
    const {distances,durations}=data.matrix;
    rows.forEach((s,i)=>{
      const j=i+1, values=[distances[0]?.[j],distances[j]?.[0],durations[0]?.[j]];
      if(values.every(measured)) [s.distRoute,s.distRetour,s.duree]=values;
    });
    return true;
  };

  function updateQuantity(){
    const vehicle=window.crActiveVehicle?.();
    const value=percent();
    if(!litres||!vehicle)return;
    const label=value===100?full:value+' %';
    percentage.textContent=label;
    litres.textContent=volume.format(window.crRadarLitres(vehicle))+' L '+toBuy;
    $('crRadarFillInput').value=value;
    $('crRadarFillInput').setAttribute('aria-valuetext',label+' · '+litres.textContent);
  }
  function cleanOrigin(dialog, address, addressButton, gps){
    const addressField=$('crRadarAddressInput');
    const list=el('div','cr-radar-saved');
    address.append(list);
    function options(){
      const items=window.getReps?.() || [];
      list.replaceChildren();
      list.hidden=!items.length;
      if(items.length)list.append(el('small','',saved));
      for(const point of items){
        if(!Number.isFinite(point.lat)||!Number.isFinite(point.lon)||typeof point.name!=='string') continue;
        list.append(button(point.name,()=>{
          addressField.value=point.name;
          addressButton.replaceChildren(document.createTextNode(point.name));
          addressField.blur();
          if(language==='fr')window.radarSetLocation(point,point.name);
          else window.crRadarUseSavedOrigin?.(point);
          address.hidden=true;
          addressButton.focus();
        }));
      }
    }
    window.crOpenRadarAddress=()=>{
      address.hidden=false;
      if(!addressField.value.trim())options();
      updateQuantity();
      if(!dialog.open)dialog.showModal();
      addressField.focus();
    };
    addressButton.addEventListener('click',options);
    addressField.addEventListener('input',()=>{list.hidden=!!addressField.value.trim();});
    if(language!=='fr'){
      const validate=button(language==='es'?'Usar esta dirección':'Usa questo indirizzo',async ()=>{
        validate.disabled=true;
        const name=addressField.value.trim();
        try {
          if(await window.crRadarResolveAddress?.()){
            addressButton.textContent=name;
            addressField.blur();
            address.hidden=true;
            addressButton.focus();
          }
        }finally{validate.disabled=false;}
      },'cr-radar-address-apply');
      addressField.after(validate);
      addressField.addEventListener('keydown',event=>{
        if(event.key==='Enter'){event.preventDefault();validate.click();}
      });
    }
    const suggestions=$('crRadarSuggestions');
    suggestions?.addEventListener('click',event=>{
      if(event.target.closest('button')){addressButton.textContent=addressField.value;addressField.blur();address.hidden=true;addressButton.focus();}
    });
    const viewport=window.visualViewport;
    const fit=()=>{
      const keyboard=dialog.open&&viewport&&innerHeight-viewport.height>100;
      dialog.classList.toggle('cr-radar-keyboard',!!keyboard);
      if(keyboard){
        dialog.style.setProperty('--viewport-top',viewport.offsetTop+'px');
        dialog.style.setProperty('--viewport-height',viewport.height+'px');
      }
    };
    viewport?.addEventListener('resize',fit);
    viewport?.addEventListener('scroll',fit);
    dialog.addEventListener('close',fit);
    gps.addEventListener('click',()=>{address.hidden=true;});
    return options;
  }
  function init(){
    const page=$('page-radar'), locate=$('locBtn'), vehicle=$('crVehicleBar');
    const origin=$('crRadarOrigin'), address=$('crRadarAddress');
    if(!page||!locate||!vehicle||!origin||!address)return;
    const toolbar=el('div','cr-radar-toolbar');
    const heading=el('h1','','Radar');
    page.querySelector('h1').replaceWith(toolbar);
    const dialog=el('dialog','cr-radar-filter');
    dialog.setAttribute('aria-labelledby','crRadarFilterTitle');
    const dialogHead=el('div','cr-radar-toolbar');
    const filterTitle=el('h2','',filters);filterTitle.id='crRadarFilterTitle';
    const closeButton=button('×',()=>dialog.close(),'cr-radar-close');
    closeButton.setAttribute('aria-label',close);
    dialogHead.append(filterTitle,closeButton);
    const filterButton=button(filters,()=>{
      updateQuantity();
      if(!address.hidden&&!$('crRadarAddressInput').value.trim())refreshSaved();
      window.crUi?.enhanceSelects(vehicle);
      dialog.showModal();
    },'cr-filter-open');
    filterButton.setAttribute('aria-haspopup','dialog');
    filterButton.insertAdjacentHTML('afterbegin','<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 7h3m6 0h9M3 17h9m6 0h3"/><circle cx="9" cy="7" r="3"/><circle cx="15" cy="17" r="3"/></svg>');
    toolbar.append(heading,filterButton);
    const modes=el('div','cr-radar-modes');
    const modeButtons=[];
    for(const [key,label,glyph] of [['cheap',cheap,'coins'],['fast',fast,'clock']]){
      const option=button('',()=>{
        mode=key;remember('mode',mode);fullList=comparing=false;
        for(const candidate of modeButtons)candidate.setAttribute('aria-pressed',String(candidate===option));
        if(window.st?.length)window.render?.();
      });
      option.dataset.mode=key;
      option.setAttribute('aria-pressed',String(mode===key));
      option.innerHTML=ic(glyph,'19px');
      option.append(document.createTextNode(label));
      modeButtons.push(option);modes.append(option);
    }
    toolbar.after(modes);
    const fill=el('section','cr-radar-fill');
    const fillHead=el('div','cr-radar-fill-head');
    const label=el('label','',quantity);label.htmlFor='crRadarFillInput';
    const explanation=el('p','',help);explanation.hidden=true;explanation.id='crRadarFillHelp';
    const info=button('ⓘ',()=>{
      explanation.hidden=!explanation.hidden;
      info.setAttribute('aria-expanded',String(!explanation.hidden));
    });
    info.setAttribute('aria-label',quantity);
    info.setAttribute('aria-controls',explanation.id);
    info.setAttribute('aria-expanded','false');
    percentage=el('output');litres=el('output','cr-radar-litres');
    fillHead.append(label,info,percentage);
    const slider=el('input');Object.assign(slider,{id:'crRadarFillInput',type:'range',min:5,max:100,step:5});
    slider.addEventListener('input',()=>{
      if(window.crSetFillPercent)window.crSetFillPercent(slider.value);
      else {
        const original=vehicle.querySelector('input[type=range]');
        if(original){original.value=slider.value;original.dispatchEvent(new Event('input',{bubbles:true}));}
      }
      updateQuantity();
    });
    vehicle.addEventListener('change',()=>updateQuantity());
    preview=el('div','cr-radar-preview');
    preview.hidden=true;
    preview.setAttribute('role','status');
    preview.setAttribute('aria-atomic','true');
    dialog.addEventListener('close',()=>{preview.hidden=true;});
    fill.append(fillHead,slider,litres,preview,explanation);
    dialog.append(dialogHead,origin,address,vehicle,fill);
    page.append(dialog);
    dialog.addEventListener('click',event=>{
      if(event.target!==dialog)return;
      const bounds=dialog.getBoundingClientRect();
      if(event.clientX<bounds.left||event.clientX>bounds.right||event.clientY<bounds.top||event.clientY>bounds.bottom)dialog.close();
    });
    const refreshSaved=cleanOrigin(dialog,address,origin.querySelector('[data-radar-source=address]'),origin.querySelector('[data-radar-source=gps]'));
    page.classList.add('cr-radar-redesign');
    origin.addEventListener('click',event=>{
      const choice=event.target.closest('[data-radar-source]');
      if(choice)remember('source',choice.dataset.radarSource);
    });
    if(!origin.hidden&&preference('source')==='address'){
      if(language==='fr')window.radarChooseSource?.('address');
      else window.crRestoreRadarAddress?.();
    }
    updateQuantity();
    ready=true;
    const tutorial=window.TUTO_ETAPES;
    if(language==='fr'&&Array.isArray(tutorial)){
      const modeStep=tutorial.find(step=>step.target==='#rg [data-k="5"]');
      const vehicleStep=tutorial.find(step=>step.target==='#crVehSel');
      const fillStep=tutorial.find(step=>step.target==='#crFillRange');
      if(modeStep)Object.assign(modeStep,{target:'.cr-radar-modes button[data-mode=fast]',action:'click',titre:'Choisis ton mode',texte:'Appuie sur Plus rapide pour comparer le temps de route.'});
      if(vehicleStep)Object.assign(vehicleStep,{target:'.cr-radar-toolbar button',texte:'Les filtres te permettent de choisir ton véhicule et ta quantité de carburant.'});
      if(fillStep)Object.assign(fillStep,{target:'.cr-radar-toolbar button',action:undefined,texte:'Dans Filtres, règle la quantité à acheter pour estimer le coût total.'});
    }
  }

  function stationCard(row,title,featured){
    const {s,total,road,purchase}=row;
    const id=String(s.id), favorite=!!getFavs()[id];
    const card=el('article','card cr-radar-card'+(featured?' best':''));
    card.id='card-'+id;
    const heading=el('div','cr-radar-card-head');
    const name=el('div');
    name.append(el('h3','',getNames()[id]||s.adresse||s.ville));
    if(title)name.append(el('small','',title));
    const menu=el('details','cr-radar-station-menu');
    const trigger=el('summary','','⋯');trigger.setAttribute('aria-label',details);
    const options=el('div','cr-radar-options');
    for(const [label,glyph,action] of [[analysis,'chart',()=>analyserDepuisRadar(id)],
      [rename,'edit',()=>openRenameModal(id)],[favorite?removeFavorite:addFavorite,'star',()=>doFav(id)]]){
      const option=button('',()=>{menu.open=false;action();});
      option.innerHTML=ic(glyph,'16px');
      option.append(document.createTextNode(label));options.append(option);
    }
    menu.append(trigger,options);heading.append(name,menu);
    const unit=el('div','cr-radar-unit');
    unit.append(el('strong','',decimals.format(s.prix)+' €/L'),el('span','',FL[resultFuel]||resultFuel));
    const metrics=el('div','cr-radar-metrics');
    const metric=(value,label)=>{
      const box=el('div');box.append(el('strong','',value),el('small','',label));return box;
    };
    const time=metric(measured(s.duree)?minutes(s.duree):'—',measured(s.duree)?oneWay:noRoute);
    const cost=metric(measured(total)?money(total):'—',measured(total)?roundTrip:noRoute);
    metrics.append(...(mode==='fast'?[time,cost]:[cost,time]));
    const direction=el('a','go cr-radar-go',go);
    direction.href=getNavigationUrl(s.lat,s.lon);direction.target='_blank';direction.rel='noopener noreferrer';
    const moreInfo=el('details','cr-radar-more');
    const summary=el('summary','',details);
    moreInfo.append(summary,el('p','',[s.adresse,s.cp,s.ville].filter(Boolean).join(' · ')));
    if(measured(total))moreInfo.append(el('p','',fuel+' '+money(purchase)+' · '+trip+' '+money(road)));
    card.append(heading,unit,metrics,direction,moreInfo);
    return card;
  }
  window.crInvalidateRadarFuel = () => {
    if(language==='fr'){
      window.radarProgressFinish?.(window.radarRequestId);
      window.radarRequestId++;
      window.radarQuery=null;
    }else window.internationalRadarRevision++;
    if(preview)preview.hidden=true;
    if(!window.st?.length)return;
    window.st=[];
    window.updateMapMarkers?.();
    const message={fr:'Carburant modifié. Relance la recherche pour voir les prix.',
      es:'Combustible cambiado. Vuelve a buscar para ver los precios.',
      it:'Carburante cambiato. Ripeti la ricerca per vedere i prezzi.'};
    $('content').replaceChildren(el('div','empty',message[language]||message.fr));
  };
  // Partager la recommandation affichée, y compris si la carte est déjà ouverte.
  let recommendedStation = null;
  window.crRadarRecommended = station => station === recommendedStation;
  function setRecommendation(station) {
    if (station === recommendedStation) return;
    recommendedStation = station;
    if (window.map && document.querySelector('#page-map.active')) window.updateMapMarkers();
  }
  window.crRadarRender = (stations,key,pricedFuel) => {
    if(preview)preview.hidden=true;
    if(!ready||!stations.length){setRecommendation(null);return false;}
    const vehicle=window.crActiveVehicle?.();
    if(!vehicle){setRecommendation(null);return false;}
    if(key!==sourceKey){sourceKey=key;fullList=comparing=false;}
    updateQuantity();
    resultFuel=pricedFuel||fu;
    const rows=stations.filter(s=>s.prix>0&&Number.isFinite(s.prix)&&Number.isFinite(s.lat)&&Number.isFinite(s.lon)).map(s=>{
      const purchase=s.prix*window.crRadarLitres(vehicle);
      const road=measured(s.distRoute)&&measured(s.distRetour)?s.prix*(s.distRoute+s.distRetour)/1000*vehicle.conso/100:null;
      return {s,purchase,road,total:road===null?null:purchase+road};
    });
    if(!rows.length){setRecommendation(null);return false;}
    const value=n=>measured(n)?n:Infinity;
    const byTime=(a,b)=>value(a.s.duree)-value(b.s.duree)||value(a.total)-value(b.total)||a.s.prix-b.s.prix;
    const byCost=(a,b)=>value(a.total)-value(b.total)||
      (measured(a.total)?byTime(a,b):a.s.prix-b.s.prix||byTime(a,b));
    const fastMode=mode==='fast';
    const known=rows.filter(row=>measured(fastMode?row.s.duree:row.total)).length;
    const ranked=rows.slice().sort(fastMode&&known?byTime:byCost);
    const best=known?ranked[0]:null;
    setRecommendation(best?.s ?? null);
    if(best&&measured(best.total)&&preview.closest('dialog').open){
      const station=best.s;
      const title=getNames()[String(station.id)]||station.adresse||station.ville;
      const changed=preview.dataset.station!==String(station.id);
      preview.dataset.station=String(station.id);
      const caption=(fastMode?fast:cheap)+(known<rows.length?' · '+known+'/'+rows.length:'');
      preview.replaceChildren(el('small','',caption),el('strong','',title),
        el('span','',money(best.total)+' · '+roundTrip));
      preview.hidden=false;
      if(changed&&!reduced.matches)preview.animate(
        [{opacity:.5,transform:'translateY(4px)'},{opacity:1,transform:'translateY(0)'}],{duration:160});
    }
    const compareAlternative=fastMode?byCost:byTime;
    const alternative=rows.reduce((choice,row)=>{
      if(!measured(fastMode?row.total:row.s.duree))return choice;
      return !choice||compareAlternative(row,choice)<0?row:choice;
    },null);
    const compareReady=best&&alternative&&best!==alternative&&measured(best.total)&&measured(alternative.total)&&
      measured(best.s.duree)&&measured(alternative.s.duree);
    const content=$('content');
    const fragment=document.createDocumentFragment();
    fragment.append(el('small','cr-radar-count',received+' · '+rows.length));
    if(known<rows.length){
      const note=known ? (fastMode?timeCount:costCount)+' · '+known+'/'+rows.length
        : fastMode&&rows.some(row=>measured(row.total)) ? costOnly : priceOnly;
      fragment.append(el('small','cr-radar-partial',note));
    }
    if(!fullList&&best){
      fragment.append(stationCard(best,mode==='fast'?fast:cheap,true));
      if(compareReady){
        const delta=Math.round((alternative.total-best.total)*100)/100;
        const seconds=alternative.s.duree-best.s.duree;
        const cost=delta?money(Math.abs(delta))+' '+(delta<0?less:more):'';
        const time=seconds?minutes(Math.abs(seconds))+' '+(seconds<0?less:more):'';
        const toggle=button('',()=>{
          comparing=!comparing;window.render?.();$('crRadarCompare')?.focus({preventScroll:true});
        },'cr-radar-compare');
        toggle.id='crRadarCompare';
        toggle.setAttribute('aria-expanded',String(comparing));
        toggle.append(el('strong','',comparing?close:mode==='fast'&&delta<0?cost+' ?':mode==='cheap'&&seconds<0?time+' ?':compare),
          el('span','',comparing?[delta?cost:'',seconds?time:''].filter(Boolean).join(' · '):mode==='fast'?time||cost:cost||time));
        fragment.append(toggle);
        if(comparing)fragment.append(stationCard(alternative,compare,false));
      }
    }
    if(best){
      const toggle=button(fullList?back:allLabel,()=>{
        fullList=!fullList;comparing=false;window.render?.();
        $('crRadarListToggle')?.focus({preventScroll:true});
        if(fullList)content.querySelector('.cr-radar-card')?.scrollIntoView({behavior:reduced.matches?'auto':'smooth',block:'start'});
      },'cr-radar-all');
      toggle.id='crRadarListToggle';toggle.setAttribute('aria-expanded',String(fullList));
      fragment.append(toggle);
    }
    if(fullList||!best) for(const row of ranked) fragment.append(stationCard(row,'',false));
    content.replaceChildren(fragment);
    return true;
  };
  document.addEventListener('click',event=>{
    for(const menu of document.querySelectorAll('.cr-radar-station-menu[open]')){
      if(!menu.contains(event.target))menu.open=false;
    }
  });
  let finger;
  document.addEventListener('touchstart',event=>{
    finger=event.touches.length===1&&$('page-radar')?.classList.contains('active')&&!event.target.closest('dialog,input')
      ?event.touches[0]:null;
  },{passive:true});
  document.addEventListener('touchcancel',()=>{finger=null;},{passive:true});
  document.addEventListener('touchend',event=>{
    const start=finger, end=event.changedTouches[0];
    finger=null;
    if(!start||!end||event.touches.length||reduced.matches)return;
    const dy=start.clientY-end.clientY, dx=start.clientX-end.clientX;
    const root=document.scrollingElement, maximum=root.scrollHeight-root.clientHeight;
    if(dy<16||dy<Math.abs(dx)||maximum<2||maximum-root.scrollTop>3)return;
    for(const node of [document.querySelector('header'),$('page-radar')]){
      node.animate([{translate:'0 0'},{translate:'0 -8px',offset:.32},{translate:'0 2px',offset:.76},{translate:'0 0'}],
        {duration:300,easing:'ease-out'});
    }
  },{passive:true});
  document.addEventListener('DOMContentLoaded',init);
})();
