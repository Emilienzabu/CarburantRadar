(() => {
  const t = window.crMigrationText, country = window.crMigrationCountry;
  const proxy = document.documentElement.dataset.accountProxy || location.origin;
  const get = id => document.getElementById(id), home = '/' + country + '/';
  document.documentElement.lang = t.lang;
  document.querySelectorAll('[data-word]').forEach(node => {node.textContent = t[node.dataset.word];});
  get('home-link').href = get('back-link').href = home;
  get('login-link').href = home + '?compte=connexion';
  get('review-link').href = home + 'compte.html?mode=review'; get('appeal-link').href = home + 'compte.html?mode=appeal';
  const [fragment, code] = location.hash.slice(1).split('=');
  const query = new URL(location.href).searchParams.get('mode');
  const mode = fragment || query || 'historique';
  // A security token never belongs in a query parameter/history.
  history.replaceState(null, '', location.pathname);
  const endpoints = {inscription:'/register', recuperation:'/account/recover', historique:'/account/migration/claim',
    review:'/account/migration/review', appeal:'/account/migration/review', suppression:'/account/delete',
    verify:'/verify-email', reset:'/account/reset', delete:'/account/confirm-delete', adopt:'/account/adopt-profile', fresh:'/account/adopt-profile'};
  const needEmail = ['inscription','recuperation','historique','review','appeal','verify'].includes(mode);
  const needPassword = ['suppression','verify','reset'].includes(mode);
  const needClaim = mode === 'historique', needParent = mode === 'appeal';
  const needsSession = ['suppression','adopt','fresh'].includes(mode);
  const validLink = !['verify','reset','delete'].includes(mode) || /^[0-9a-f]{48}$/.test(code || '');
  if (!Object.hasOwn(endpoints, mode) || !validLink) {get('title').textContent=t.invalid;return;}
  const [title, intro, action] = t.flows[mode];
  get('title').textContent=title; get('intro').textContent=intro; get('submit').textContent=action;
  for (const [id, visible] of [['email',needEmail],['password',needPassword],['claim',needClaim],['parent',needParent]]) {
    get(id+'-field').hidden=!visible; get(id).required=visible;
  }
  if(mode==='suppression') get('password').autocomplete='current-password';
  get('form').hidden=false;
  get('review-link').hidden=mode==='review'; get('appeal-link').hidden=mode==='appeal';
  get('form').addEventListener('submit', async event => {
    event.preventDefault(); get('submit').disabled=true; get('status').textContent=t.loading;
    const body={country};
    if (needEmail) body.email=get('email').value.trim().toLowerCase();
    if (needPassword) body.password=get('password').value;
    if (needClaim) body.claim=get('claim').value.trim().toLowerCase();
    if (needParent) body.parent=get('parent').value.trim();
    if (['review','appeal'].includes(mode)) body.kind=mode;
    if (code) body.code=code;
    if (mode==='verify') body.data={favs:{},names:{},reps:[],prefs:{}};
    if (mode==='fresh') body.mode='fresh';
    const headers={'Content-Type':'application/json'};
    if (needsSession) headers.Authorization='Bearer '+(localStorage.getItem('cr_account_token')||'');
    try {
      const response=await fetch(new URL(endpoints[mode], proxy), {
        method:'POST',headers,body:JSON.stringify(body),cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',
      });
      const result=await response.json();
      if(!response.ok){get('status').textContent=t[result.error] || (response.status===429?t.rate_limited:t.unavailable);return;}
      get('form').hidden=true;get('intro').hidden=true;
      if(result.reference && ['review','appeal'].includes(mode)){
        get('case-id').textContent=result.reference;get('case').hidden=false;get('status').textContent=t.reviewAccepted;
      }else{
        get('status').textContent=({historique:t.claimAccepted,verify:t.activated,reset:t.resetDone,delete:t.deleted,adopt:t.adopted,fresh:t.freshDone})[mode]||t.accepted;
      }
      if(['verify','reset'].includes(mode)){get('login-link').hidden=false;get('login-link').focus();}
      if(mode==='reset'&&result.email&&typeof PasswordCredential==='function'&&navigator.credentials?.store){
        navigator.credentials.store(new PasswordCredential({id:result.email,password:body.password})).catch(()=>{});
      }
      if(['reset','delete'].includes(mode) && localStorage.getItem('cr_account_email')===result.email){
        for(const key of Object.keys(localStorage)) if(key.startsWith('cr_migration_profile_')) localStorage.removeItem(key);
        localStorage.removeItem('cr_account_token');localStorage.removeItem('cr_account_email');
      }
    }catch{get('status').textContent=t.unavailable;}
    finally{get('claim').value='';get('password').value='';get('submit').disabled=false;}
  });
})();
