(() => {
  const country=window.crMigrationCountry;
  if(!['espagne','italie'].includes(country))return;
  const es=country==='espagne';
  const t=window.crMigrationText;
  const words=es?{
    credits:'Mis créditos', available:'Créditos disponibles', claim:'Obtener 1 crédito gratuito', next:'Próximo crédito:',
    alerts:'Mis alertas', notice:'Modo de prueba · sin notificaciones reales.', create:'Nueva alerta', place:'Lugar', position:'Mi posición',
    fuel:'Combustible', radius:'Radio', threshold:'Bajada frente a la media', activate:'Activar alerta', save:'Guardar cambios',
    cancel:'Cancelar', saved:'Alertas guardadas', edit:'Editar', pause:'Pausar', resume:'Reactivar', remove:'Eliminar',
    active:'Activa', inactive:'En pausa', notEnough:'No tienes créditos disponibles.', use:'Usar 1 crédito', later:'Más tarde',
    confirm:'Activar una alerta utiliza 1 crédito, no dinero real.', removeConfirm:'¿Eliminar esta alerta?', geo:'No se pudo obtener la ubicación.',
    enablePush:'Activar notificaciones', pushNeeded:'Notificaciones pendientes',
    pushBlocked:'Permite las notificaciones de CarburantRadar en los ajustes del navegador.',
    pushUnavailable:'No se pudieron activar las notificaciones en este dispositivo. En iPhone, abre CarburantRadar desde la pantalla de inicio.',
    empty:'Todavía no hay alertas.', select:'Lugar actual de la alerta', plus:'Acceso Plus activo', noPlus:'Cuenta gratuita',
  }:{
    credits:'I miei crediti', available:'Crediti disponibili', claim:'Ottieni 1 credito gratuito', next:'Prossimo credito:',
    alerts:'I miei avvisi', notice:'Modalità di prova · nessuna notifica reale.', create:'Nuovo avviso', place:'Luogo', position:'La mia posizione',
    fuel:'Carburante', radius:'Raggio', threshold:'Calo rispetto alla media', activate:'Attiva avviso', save:'Salva modifiche',
    cancel:'Annulla', saved:'Avvisi salvati', edit:'Modifica', pause:'Metti in pausa', resume:'Riattiva', remove:'Elimina',
    active:'Attivo', inactive:'In pausa', notEnough:'Non hai crediti disponibili.', use:'Usa 1 credito', later:'Più tardi',
    confirm:'Attivare un avviso utilizza 1 credito, non denaro reale.', removeConfirm:'Eliminare questo avviso?', geo:'Posizione non disponibile.',
    enablePush:'Attiva le notifiche', pushNeeded:'Notifiche da attivare',
    pushBlocked:'Consenti le notifiche di CarburantRadar nelle impostazioni del browser.',
    pushUnavailable:'Impossibile attivare le notifiche. Su iPhone, apri CarburantRadar dalla schermata Home.',
    empty:'Non ci sono ancora avvisi.', select:'Luogo attuale dell’avviso', plus:'Accesso Plus attivo', noPlus:'Account gratuito',
  };
  const make=(tag,attrs={},label)=>{const n=document.createElement(tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);
    if(label!==undefined)n.textContent=label;return n;};
  const header=document.querySelector('header'), menu=header?.querySelector('.menu-btn');
  if(!header||!menu)return;
  header.children[1]?.classList.add('cr-header-brand');
  const coin=make('button',{type:'button',id:'crHeaderCredits',class:'cr-header-credits','aria-label':words.credits});
  coin.append(make('span',{'data-icon':'coins','data-icon-taille':'17px'}),make('span',{id:'crHeaderCreditCount','aria-live':'polite'},'—'));
  if(!window.CR_FREE_ACCESS)header.insertBefore(coin,menu);
  let back='radar', backToMenu=false, state=null, busy=false, sequence=0, editing=null, retry=null;
  function page(id,title){
    const p=make('section',{id:'page-'+id,class:'page cr-money-page'});
    const inner=make('div',{class:'cr-money-inner'}), row=make('div',{class:'cr-money-row'});
    const go=make('button',{type:'button',class:'cr-money-back','aria-label':t.back},'‹');
    go.onclick=()=>{showPage(back);if(backToMenu)openMenu();};row.append(go,make('h1',{},title));inner.append(row);p.append(inner);
    if(id!=='credits'||!window.CR_FREE_ACCESS)document.querySelector('.nav-bar').after(p);
    return inner;
  }
  const credits=page('credits',words.credits), alerts=page('alertes-plus',words.alerts);
  const hero=make('div',{class:'cr-money-hero'}), balance=make('strong',{'data-credit-number':''},'—');
  hero.append(balance,make('span',{},words.available));credits.append(hero);
  const claim=make('button',{type:'button','data-plus-claim':''},words.claim);credits.append(claim);
  const cooldown=make('p',{class:'cr-money-notice'}), plan=make('p',{class:'cr-money-notice'});credits.append(cooldown,plan);
  const creditNote=make('p',{role:'status',class:'cr-money-notice'});credits.append(creditNote);
  const alertNote=make('p',{role:'status',class:'cr-money-notice'});
  const previewNote=make('p',{class:'cr-money-notice'},words.notice);
  alerts.append(previewNote,alertNote);
  const liveAlerts=value=>value?.liveAlertCountries?.includes(country);
  async function pushSubscription(){
    if(!('serviceWorker' in navigator)||!('PushManager' in window)||!('Notification' in window))throw new Error(words.pushUnavailable);
    const permission=Notification.permission==='default'?await Notification.requestPermission():Notification.permission;
    if(permission!=='granted')throw new Error(words.pushBlocked);
    try{
      const worker=new URL('../service-worker.js',location.href);
      await navigator.serviceWorker.register(worker);
      const registration=await navigator.serviceWorker.ready;
      const key=window.urlBase64ToUint8Array(window.VAPID_PUBLIC_KEY);
      const sub=await registration.pushManager.getSubscription()||
        await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
      return sub.toJSON();
    }catch{throw new Error(words.pushUnavailable);}
  }
  for(const section of [credits,alerts]){
    const login=make('button',{type:'button','data-migration-login':''},t.login);login.onclick=()=>onboardingOuvrirCompte('login');section.append(login);
  }
  const form=make('form',{class:'cr-money-panel cr-alert-form','data-migration-alert-form':''});
  form.append(make('h2',{},words.create));
  function select(id,title,options){
    const wrapper=make('div'),label=make('label',{for:id,class:'cr-alert-select-label'},title);
    const field=make('select',{id,'data-cr-select':''});
    for(const [value,label] of options)field.append(make('option',{value},label));
    wrapper.append(label,field);form.append(wrapper);return field;
  }
  const place=select('crIntlPlace',words.place,[['position',words.position]]);
  const fuel=select('crIntlFuel',words.fuel,Object.entries(FL));
  const radius=select('crIntlRadius',words.radius,[5,10,20,50].map(n=>[n,n+' km']));
  const thresholdLabel=make('label',{for:'crIntlThreshold',class:'cr-alert-select-label'},words.threshold);
  const threshold=make('input',{type:'range',min:'1',max:'6',step:'1',value:'3',id:'crIntlThreshold'});
  const thresholdValue=make('output',{for:'crIntlThreshold'},'3 %');threshold.oninput=()=>thresholdValue.textContent=threshold.value+' %';
  const submit=make('button',{type:'submit',class:'cr-alert-submit'},words.activate);
  const cancel=make('button',{type:'button',class:'cr-alert-cancel'},words.cancel);cancel.hidden=true;
  form.append(thresholdLabel,threshold,thresholdValue,submit,cancel);alerts.append(form);
  const saved=make('section',{class:'cr-alert-saved'});saved.append(make('h2',{},words.saved));
  const list=make('ul',{'data-migration-alert-list':''});saved.append(list);alerts.append(saved);
  const oldBody=document.querySelector('#alertAcc');
  if(oldBody){
    const oldHeader=oldBody.previousElementSibling;oldBody.hidden=true;
    const open=make('button',{type:'button',class:'add-btn',id:'crIntlAlerts'},words.alerts);
    open.onclick=()=>openPanel('alertes-plus');
    if(oldHeader){oldHeader.hidden=true;oldHeader.after(open);}else oldBody.before(open);
  }
  // Do not invoke the old unauthenticated /subscribe or the Push API.
  window.toggleAlert=window.activateAlert=window.deactivateAlert=()=>openPanel('alertes-plus');
  window.updateAlertUI=()=>{};
  window.crInternationalMoney=openPanel;
  window.crRegisterPlus?.(openPanel);
  function openPanel(id,menu=false){
    if(window.CR_FREE_ACCESS&&id==='credits')return;
    const previous=pageActuelle();
    if(!['credits','alertes-plus'].includes(previous)){back=previous;backToMenu=menu;}
    closeMenu();showPage(id);void refresh();
  }
  coin.onclick=()=>openPanel('credits');
  function places(){
    const old=place.value;place.replaceChildren(make('option',{value:'position'},words.position));
    if(editing)place.prepend(make('option',{value:'existing'},words.select));
    try{getReps().forEach((rep,index)=>place.append(make('option',{value:'rep:'+index},String(rep.name).slice(0,80))));}catch{}
    place.value=editing?'existing':([...place.options].some(o=>o.value===old)?old:'position');
    if(window.crUi?.enhanceSelects)crUi.enhanceSelects(form);
  }
  function resetForm(item=null){
    editing=item;retry=null;places();
    fuel.value=item?.carburant||(Object.hasOwn(FL,fu)?fu:Object.keys(FL)[0]);radius.value=String(item?.rayon||5);
    threshold.value=String(Math.min(item?.seuil||3,6));thresholdValue.textContent=threshold.value+' %';
    submit.textContent=item?words.save:words.activate;cancel.hidden=!item;
    for(const field of [fuel,radius,place])field.dispatchEvent(new Event('change'));
  }
  cancel.onclick=()=>resetForm();
  const confirm=make('dialog',{class:'cr-credit-confirm','aria-labelledby':'crIntlConfirm'});
  const cf=make('form',{method:'dialog'}), ct=make('h2',{id:'crIntlConfirm'});
  const cp=make('p'), yes=make('button',{type:'submit',value:'use'},words.use), no=make('button',{type:'submit',value:'later'},words.later);
  cf.append(ct,cp,yes,no);confirm.append(cf);document.body.append(confirm);
  function ask(title,detail,button){
    if(confirm.open)return Promise.resolve(false);
    ct.textContent=title;cp.textContent=detail;yes.textContent=button;confirm.returnValue='';confirm.showModal();
    return new Promise(resolve=>confirm.addEventListener('close',()=>resolve(confirm.returnValue==='use'),{once:true}));
  }
  window.addEventListener('cr-international-credit-state',event=>render(event.detail));
  function render(value){
    state=value;
    previewNote.hidden=!value||liveAlerts(value);
    const alertsAvailable=Array.isArray(value?.alerts);
    const logged=!!getToken();
    for(const node of document.querySelectorAll('[data-migration-login]'))node.hidden=(logged||credits.contains(node))&&!!value;
    claim.hidden=!value?.canClaimToday;form.hidden=!alertsAvailable;saved.hidden=!alertsAvailable;
    if(value&&!alertsAvailable)alertNote.textContent=t.unavailable;
    else if(alertNote.textContent===t.unavailable)alertNote.textContent='';
    balance.textContent=value?String(value.credits):'—';coin.lastElementChild.textContent=balance.textContent;
    cooldown.textContent=value&&!value.canClaimToday?words.next+' '+new Date(value.nextClaimAt).toLocaleString(es?'es-ES':'it-IT'):'';
    plan.textContent=value?(value.plus.active?words.plus:words.noPlus):'';
    list.replaceChildren();
    const listItems=(value?.alerts||[]).filter(a=>(a.country||'france')===country);
    if(!listItems.length)list.append(make('li',{},words.empty));
    for(const item of listItems){
      const card=make('li',{class:'cr-money-panel cr-alert-card','data-alert-id':item.id});
      const row=make('div',{class:'cr-alert-card-head'});row.append(make('h3',{},item.name),
        make('span',{class:'cr-alert-badge'+(item.active?' is-active':'')},item.active?words.active:liveAlerts(value)&&item.needsNotifications?words.pushNeeded:words.inactive));
      const metrics=make('p',{},(FL[item.carburant]||item.carburant)+' · '+item.rayon+' km · '+item.seuil+' %');
      const buttons=make('div',{class:'cr-alert-card-actions'});
      for(const [action,label] of [['edit',words.edit],['toggle',item.active?words.pause:liveAlerts(value)&&item.needsNotifications?words.enablePush:words.resume],['remove',words.remove]]){
        const button=make('button',{type:'button','data-alert-action':action},label);
        button.onclick=async()=>{
          if(busy)return;
          if(action==='edit'){resetForm(item);form.scrollIntoView({behavior:'smooth'});return;}
          if(action==='remove'&&!await ask(words.remove,words.removeConfirm,words.remove))return;
          const token=getToken();
          const body={id:item.id};
          if(action==='toggle'){
            body.active=!item.active;
            if(body.active&&liveAlerts(state)){
              button.disabled=true;
              try{body.sub=await pushSubscription();}
              catch(error){alertNote.textContent=error.message;return;}
              finally{button.disabled=false;}
            }
          }
          if(token===getToken())await mutate('alerts/'+action,body,alertNote);
        };buttons.append(button);
      }
      card.append(row,metrics,window.crMenuActionDisclosure?.(row.textContent.trim(),buttons)||buttons);list.append(card);
    }
  }
  async function request(action,body={}){
    const wallet=action==='claim'||(action==='status'&&pageActuelle()==='credits');
    const current=()=>wallet?window.crCreditIdentity?.current()||getToken():getToken();
    const token=wallet&&window.crCreditIdentity?await window.crCreditIdentity.ensure():getToken();
    const order=++sequence;
    if(!token){render(null);return null;}
    const res=await fetch(new URL('/plus/'+action,document.documentElement.dataset.accountProxy||location.origin),{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
      body:JSON.stringify(body),cache:'no-store'});
    const data=await res.json();
    if(token!==current()||order!==sequence)return null;
    if(!res.ok)throw new Error(data.error||t.unavailable);
    render(data);return data;
  }
  async function refresh(){if(busy)return;try{await request('status');}catch{render(null);creditNote.textContent=t.unavailable;}}
  async function mutate(action,body,note){
    if(busy||(!getToken()&&action!=='claim'))return null;busy=true;claim.disabled=true;submit.disabled=true;note.textContent=t.loading;
    try{const result=await request(action,body);note.textContent='';return result;}
    catch(error){note.textContent=error.message==='credits_insufficient'?words.notEnough:t[error.message]||t.unavailable;return null;}
    finally{busy=false;claim.disabled=false;submit.disabled=false;}
  }
  claim.onclick=()=>mutate('claim',{},creditNote);
  async function point(){
    if(place.value==='existing'&&editing)return {lat:editing.lat,lon:editing.lon,name:editing.name};
    if(place.value.startsWith('rep:')){const rep=getReps()[Number(place.value.slice(4))];if(rep)return {lat:rep.lat,lon:rep.lon,name:rep.name};}
    if(Number.isFinite(la)&&Number.isFinite(lo))return {lat:la,lon:lo,name:words.position};
    return new Promise((resolve,reject)=>navigator.geolocation?.getCurrentPosition(p=>resolve({lat:p.coords.latitude,lon:p.coords.longitude,name:words.position}),
      ()=>reject(new Error(words.geo)),{timeout:7000})??(navigator.geolocation?undefined:reject(new Error(words.geo))));
  }
  let preparingAlert=false;
  form.onsubmit=async event=>{
    event.preventDefault();if(busy||preparingAlert||!state)return;
    preparingAlert=true;
    const token=getToken(), previous=editing;
    try{
      if(!window.CR_FREE_ACCESS&&!previous&&!state.plus.active){
        if(state.credits<1){alertNote.textContent=words.notEnough;return;}
        if(!await ask(words.activate,words.confirm,words.use)||token!==getToken())return;
      }
      let sub;
      if(liveAlerts(state)&&!previous){
        try{sub=await pushSubscription();}
        catch(error){alertNote.textContent=error.message;return;}
      }
      const chosen=await point();if(token!==getToken())return;
      const settings={...chosen,name:String(chosen.name).slice(0,80),country,carburant:fuel.value,rayon:Number(radius.value),seuil:Number(threshold.value)};
      const hash=JSON.stringify(settings);
      if(sub)settings.sub=sub;
      if(!retry||retry.hash!==hash||retry.token!==token)retry={hash,token,id:crypto.randomUUID()};
      const result=await mutate(previous?'alerts/edit':'alerts/add',{id:previous?.id||retry.id,settings,confirm:true},alertNote);
      if(result)resetForm();
    }catch{alertNote.textContent=words.geo;}
    finally{preparingAlert=false;}
  };
  let observedToken=getToken();
  window.addEventListener('cr-account-updated',()=>{
    if(getToken()===observedToken){if(!state)void refresh();return;}
    observedToken=getToken();sequence++;retry=null;resetForm();render(null);void refresh();
  });
  window.addEventListener('cr-page-shown',event=>{
    if(!['credits','alertes-plus'].includes(event.detail)&&confirm.open)confirm.close('later');
    if(event.detail==='alertes-plus')places();
  });
  resetForm();render(null);window.addEventListener('load',()=>{try{hydraterIcones();}catch{}void refresh();});
})();
