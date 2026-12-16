(() => {
  const country=window.crMigrationCountry, t=window.crMigrationText, home='/'+country+'/';
  if(!country||typeof window.updateCompteUI!=='function')return;
  const proxy = document.documentElement.dataset.accountProxy || location.origin;
  let ready=false, historicalPending=false, countryNeedsDecision=false, appliedToken=null, syncing=false, pendingSync=false;
  let vehicleBaseline=[], defaultBaseline=null, vehicleRevision=0, savedVehicleRevision=0;
  const vehicleSignal='cr_account_vehicle_update';
  function rememberVehicles(prefs){
    vehicleBaseline=Array.isArray(prefs.vehicles)?prefs.vehicles:[];
    defaultBaseline=prefs.vehicleDefault||null;
  }
  window.crSyncVehicles=()=>{
    vehicleRevision++;
    void window.synchroniserVersServeur();
  };
  const profileKeys=['cr_favs','cr_names','cr_reps','cr_fu','cr_ra','cr_vehicles','cr_vehicle_default','cr_preferred_fuel','cr_alert_key','cr_alert_info','cr_dest_favs','cr_consumption','cr_fill_pct','cr_tank_size'];
  const cacheKey=(c,key)=>'cr_migration_profile_'+c+'_'+key;
  function clearProfileCache(){
    for(const c of ['france','espagne','italie'])for(const key of profileKeys)localStorage.removeItem(cacheKey(c,key));
  }
  function link(label,mode,id){
    const a=document.createElement('a');a.textContent=label;a.href=home+'compte.html?mode='+mode;a.className='cr-migration-link';if(id)a.id=id;return a;
  }
  const form=document.getElementById('compteFormulaire'), connected=document.getElementById('compteConnecte');
  if(!form||!connected)return;
  const help=document.createElement('div');help.className='cr-migration-links';
  help.append(link(t.forgot,'recuperation'),link(t.claimLink,'historique'));
  form.append(help);
  const manage=document.createElement('div');manage.className='cr-migration-links';
  const adopt=link(t.adopt,'adopt','crHistoricalAdopt');adopt.hidden=true;
  const fresh=link(t.fresh,'fresh','crHistoricalFresh');fresh.hidden=true;
  manage.append(adopt,fresh,link(t.erase,'suppression'));connected.append(manage);
  const oldUpdate=window.updateCompteUI;
  window.updateCompteUI=function(){
    oldUpdate();
    adopt.hidden=fresh.hidden=!getToken()||!historicalPending||!countryNeedsDecision;
    if(country!=='france')window.dispatchEvent(new Event('cr-account-updated'));
  };
  const oldMode=window.basculerModeCompte;
  window.basculerModeCompte=function(mode){
    if(mode==='creer'){location.assign(home+'compte.html?mode=inscription');return;}
    oldMode(mode);
  };
  window.creerCompte=()=>location.assign(home+'compte.html?mode=inscription');
  window.crMigrationProfile=function(payload){
    const token=getToken();if(!token||!payload?.ok)return;
    ready=false;if(appliedToken&&appliedToken!==token)clearProfileCache();
    appliedToken=token;
    historicalPending=payload.historicalPending===true;
    countryNeedsDecision=payload.countryNeedsDecision===true;
    // Apply an explicit blank profile too; otherwise cached preferences from
    // another session/country could reappear on the next sync.
    const d=payload.data||{}, prefs=d.prefs||{};
    rememberVehicles(prefs);
    savedVehicleRevision=vehicleRevision;
    const selected=Object.hasOwn(FL,prefs.fu)?prefs.fu:Object.keys(FL)[0];
    const radius=[5,10,20,50,100].includes(Number(prefs.ra))?Number(prefs.ra):5;
    for(const key of profileKeys)localStorage.removeItem(cacheKey(country,key));
    try{
      appliquerDonneesServeur({favs:d.favs||{},names:d.names||{},reps:Array.isArray(d.reps)?d.reps:[],
        prefs:{fu:selected,ra:radius,vehicles:vehicleBaseline,vehicleDefault:defaultBaseline}});
      rafraichirApresSync();
    }catch{ready=false;return;}
    ready=true;updateCompteUI();
  };
  const oldLogout=window.seDeconnecter;
  window.seDeconnecter=function(){
    ready=false;historicalPending=false;countryNeedsDecision=false;appliedToken=null;
    oldLogout();clearProfileCache();
    // Clear current render immediately, without carrying a labelled place or
    // selected vehicle into the next account.
    try{
      appliquerDonneesServeur({favs:{},names:{},reps:[],prefs:{fu:Object.keys(FL)[0],ra:5,
        vehicles:[],vehicleDefault:null}});rafraichirApresSync();
    }catch{}
    updateCompteUI();
  };
  window.seConnecter=async function(email,password){
    const button=document.getElementById('btnActionCompte');if(button.disabled)return;
    button.disabled=true;button.textContent=t.loading;
    try{
      const response=await fetch(new URL('/login',proxy),{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({email:email.trim().toLowerCase(),password,country}),cache:'no-store',redirect:'error'});
      const result=await response.json();
      if(!response.ok||!result.ok){afficherErreurCompte(t[result.error]||t.invalid_credentials);return;}
      ready=false;
      if(localStorage.getItem('cr_account_email')!==email.trim().toLowerCase())clearProfileCache();
      localStorage.setItem('cr_account_token',result.token);localStorage.setItem('cr_account_email',email.trim().toLowerCase());
      document.getElementById('compteEmail').value='';document.getElementById('compteMdp').value='';
      window.crMigrationProfile(result);fermerOnboarding(true);
    }catch{afficherErreurCompte(t.unavailable);}
    finally{button.disabled=false;button.textContent=t.login;}
  };
  window.synchroniserVersServeur=async function(){
    if(!ready||!getToken()||getToken()!==appliedToken)return;
    if(countryNeedsDecision&&vehicleRevision===savedVehicleRevision)return;
    if(syncing){pendingSync=true;return;}
    syncing=true;const token=getToken();
    try{
      const data=collecterDonneesLocales();
      const revision=vehicleRevision;
      const changed=revision!==savedVehicleRevision;
      const {vehicles,vehicleDefault}=data.prefs;
      delete data.prefs.vehicles;
      delete data.prefs.vehicleDefault;
      if(changed){
        const previous=new Map(vehicleBaseline.map(v=>[v.id,v]));
        const current=new Set(vehicles.map(v=>v.id));
        data.prefs.vehicleEdit={
          upsert:vehicles.filter(v=>JSON.stringify(previous.get(v.id))!==JSON.stringify(v)),
          remove:vehicleBaseline.filter(v=>!current.has(v.id)).map(v=>v.id),
          ...(vehicleDefault!==defaultBaseline&&{defaultId:vehicleDefault}),
        };
      }
      // A new country that has not explicitly adopted an ambiguous legacy
      // profile must not cause an automatic empty overwrite of that archive.
      const response=await fetch(new URL('/account',proxy),{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
        body:JSON.stringify({country,data}),cache:'no-store',redirect:'error'});
      if(response.status===401&&token===getToken())window.crMigrationExpire();
      if(changed&&response.ok&&token===getToken()){
        const result=await response.json();
        if(Array.isArray(result.vehicles)&&token===getToken()){
          savedVehicleRevision=revision;
          if(vehicleRevision===revision){
            rememberVehicles(result);
            window.crApplyServer(result.vehicles,result.vehicleDefault);
          }else rememberVehicles({vehicles,vehicleDefault});
          localStorage.setItem(vehicleSignal,crypto.randomUUID());
        }
      }
    }catch{}
    finally{syncing=false;if(pendingSync){pendingSync=false;void window.synchroniserVersServeur();}}
  };
  window.crMigrationExpire=function(){
    ready=false;historicalPending=false;countryNeedsDecision=false;appliedToken=null;clearProfileCache();
    localStorage.removeItem('cr_account_token');localStorage.removeItem('cr_account_email');updateCompteUI();
    try{appliquerDonneesServeur({favs:{},names:{},reps:[],prefs:{fu:Object.keys(FL)[0],ra:5,
      vehicles:[],vehicleDefault:null}});rafraichirApresSync();}catch{}
  };
  window.addEventListener('storage',event=>{
    if(event.key==='cr_account_token'&&event.newValue!==appliedToken)location.reload();
    if(event.key===vehicleSignal&&ready&&!syncing&&vehicleRevision===savedVehicleRevision){
      const token=getToken();
      fetch(new URL('/account?country='+country,proxy),{headers:{Authorization:'Bearer '+token},cache:'no-store'})
        .then(response=>response.json()).then(payload=>{
          if(token!==getToken()||syncing||vehicleRevision!==savedVehicleRevision||!payload.ok)return;
          rememberVehicles(payload.data.prefs);
          window.crApplyServer(vehicleBaseline,defaultBaseline);
        }).catch(()=>{});
    }
  });
  window.addEventListener('load',()=>{
    const url=new URL(location.href);
    if(url.searchParams.get('compte')==='connexion'){
      url.searchParams.delete('compte');history.replaceState(null,'',url);onboardingOuvrirCompte('login');
    }
  });
})();
