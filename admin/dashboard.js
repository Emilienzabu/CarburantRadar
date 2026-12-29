const proxy = 'https://carburant-proxy.emilienzabukovec09.workers.dev';
const byId = id => document.getElementById(id);
const number = new Intl.NumberFormat('fr-FR');
const date = new Intl.DateTimeFormat('fr-FR', {dateStyle:'medium', timeZone:'UTC'});
const fmt = value => value == null ? '–' : number.format(value);
const day = value => date.format(new Date(value));
let key, overview, overviewRequest;
let chartPoints = [], selectedDay, dayRequest;
let rankingRequest;
const directory = new Map();
const accountPages = {current:'', legacy:''};
let range = document.querySelector('[data-range][aria-pressed=true]').dataset.range;

async function api(path, body, signal) {
  const headers = {'X-Admin-Key':key};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const timeout = AbortSignal.timeout(12000);
  const response = await fetch(proxy + path, {headers, cache:'no-store', method:body === undefined ? 'GET' : 'POST',
    ...(body !== undefined && {body:JSON.stringify(body)}), signal:signal ? AbortSignal.any([signal, timeout]) : timeout});
  const result = await response.json();
  if (!response.ok) {
    const message = {
      gift_changed:'Ce code vient d’être utilisé. Actualise ses caractéristiques avant de continuer.',
      gift_protected:'Ce code de concours est protégé.',
      code_invalid:'Ce code est introuvable ou déjà supprimé.',
      contest_unconfigured:'Aucune édition programmée.',
      contest_still_open:'Le tirage est disponible après la clôture.',
      contest_no_eligible_entries:'Aucun participant éligible vérifié.',
      contest_drawn:'Le tirage a déjà été effectué.',
      contest_mail_review:'Envoi à vérifier dans Brevo avant toute nouvelle action.',
    }[result.error] || {
      403:'Accès refusé. Vérifie la clé admin.', 429:'Trop de demandes. Réessaie dans un instant.'
    }[response.status] || (result.error === 'gift_settings_invalid'
      ? 'Vérifie la date limite et le nombre d’utilisations.' : 'Le service est momentanément indisponible.');
    throw new Error(message);
  }
  return result;
}

function row(values) {
  const tr = document.createElement('tr');
  for (const value of values) tr.insertCell().textContent = value;
  return tr;
}

function renderChart() {
  if (!overview || byId('activity').hidden) return;
  const canvas = byId('trendChart');
  const {width, height} = canvas.getBoundingClientRect();
  const scale = window.devicePixelRatio || 1;
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx || width < 10 || height < 10) return;
  ctx.scale(scale, scale);
  let points;
  if (range === '6m' || range === '1y') {
    const start = new Date(overview.today + 'T00:00:00Z');
    const originalDay = start.getUTCDate();
    start.setUTCDate(1);
    start.setUTCMonth(start.getUTCMonth() - (range === '6m' ? 6 : 12));
    const endOfMonth = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0));
    start.setUTCDate(Math.min(originalDay, endOfMonth.getUTCDate()));
    points = overview.days.filter(point => point.date >= start.toISOString().slice(0, 10));
  } else {
    points = overview.days.slice(-Number(range));
  }
  chartPoints = points.map((point,index) => ({
    ...point, x:32 + (width-40)*index/Math.max(1,points.length-1)
  }));
  if (!points.length) return;
  const max = Math.max(1, ...points.map(point => point.devices));
  const baseline = height - 12, top = 14, left = 32, right = width - 8;
  ctx.font = '12px system-ui';
  ctx.textBaseline = 'middle';
  for (const mark of [0, Math.ceil(max / 2), max].filter((value,index,all) => all.indexOf(value) === index)) {
    const y = baseline - (baseline - top) * mark / max;
    ctx.fillStyle = '#a4afbf';
    ctx.fillText(fmt(mark), 0, y);
    ctx.strokeStyle = '#333e51';
    ctx.beginPath(); ctx.moveTo(left,y); ctx.lineTo(right,y); ctx.stroke();
  }
  const accent = getComputedStyle(canvas).getPropertyValue('--accent').trim();
  const coordinates = chartPoints.map(point => ({...point,
    y:baseline - (baseline-top)*point.devices/max}));
  ctx.beginPath();
  ctx.moveTo(coordinates[0].x, coordinates[0].y);
  for (let i=1;i<coordinates.length;i++) {
    const a=coordinates[i-1], b=coordinates[i], middle=(a.x+b.x)/2;
    ctx.bezierCurveTo(middle,a.y,middle,b.y,b.x,b.y);
  }
  ctx.strokeStyle = accent; ctx.lineWidth = 2.5; ctx.stroke();
  ctx.fillStyle = accent;
  for (const point of coordinates) {
    const active = point.date === selectedDay?.date;
    if (range !== '7' && !active) continue;
    ctx.beginPath();
    ctx.arc(point.x,point.y,active?5:3,0,Math.PI*2);
    ctx.fill();
  }
  byId('chartStart').textContent = day(points[0].date);
  byId('chartEnd').textContent = day(points.at(-1).date);
}

function renderOverview() {
  const years = byId('rankingYear');
  const currentYear = Number(overview.today.slice(0, 4));
  if (!years.options.length || Number(years.options[0].value) !== currentYear) {
    years.replaceChildren(new Option(currentYear, currentYear), new Option(currentYear - 1, currentYear - 1));
  }
  for (const button of document.querySelectorAll('[data-metric]')) {
    const metric = overview[button.dataset.metric];
    const connections = button.getAttribute('aria-pressed') === 'true';
    button.querySelector('strong').textContent = fmt(connections ? metric.connections : metric.devices);
    button.querySelector('small').textContent = connections
      ? (metric.connections == null ? 'Connexions non mesurées' : 'Connexions mesurées')
      : (button.dataset.metric === 'daily' ? 'Appareils actifs' : 'Journées-appareil cumulées');
  }
  const last = overview.previous.devices;
  const change = last ? Math.round((overview.monthly.devices - last) * 100 / last) : null;
  const trend = byId('trend');
  trend.textContent = change == null ? '' : (change > 0 ? '+' : '') + change + ' %';
  trend.className = change > 0 ? 'positive' : change < 0 ? 'negative' : '';
  trend.title = 'Par rapport aux mêmes jours du mois précédent';
  renderDay();
  renderChart();
}

async function loadRanking() {
  rankingRequest?.abort();
  const request = new AbortController();
  rankingRequest = request;
  const status = byId('rankingStatus');
  const rows = byId('rankingRows');
  rows.replaceChildren();
  status.textContent = 'Chargement…';
  const query = new URLSearchParams({scope:byId('scope').value, year:byId('rankingYear').value});
  try {
    const data = await api('/admin/activity-ranking?' + query, undefined, request.signal);
    if (request.signal.aborted) return;
    rows.replaceChildren(...data.accounts.map(account => row([fmt(account.rank), account.email, fmt(account.days)])));
    status.textContent = data.accounts.length ? 'Classement établi sur les jours enregistrés depuis l’activation du suivi.' : 'Aucune activité de compte enregistrée sur cette période.';
  } catch (error) {
    if (!request.signal.aborted) status.textContent = error.message;
  }
}

function renderDay() {
  const view = selectedDay || {...overview.daily, people:overview.people, peopleNext:overview.peopleNext};
  const isToday = view.date === overview.today;
  byId('activityDayTitle').textContent = isToday ? 'Utilisateurs d’aujourd’hui' : 'Utilisateurs du jour sélectionné';
  byId('todayDate').textContent = day(view.date);
  const rows = view.people.map(person => row([person.email || 'Anonyme', fmt(person.connections)]));
  if (!rows.length) rows.push(row(['Aucune activité ce jour-là', '–']));
  byId('todayRows').replaceChildren(...rows);
  byId('nextPeople').hidden = view.peopleNext == null;
  byId('dayStatus').textContent = !isToday && view.people.length && view.people.every(person => !person.email)
    ? 'Seuls les visiteurs anonymisés restent disponibles pour cette date.' : '';
}

async function selectDay(point) {
  dayRequest?.abort();
  const request = new AbortController();
  dayRequest = request;
  const scope = byId('scope').value;
  selectedDay = point.date === overview.today ? null : {...point, people:[], peopleNext:null};
  renderDay();
  renderChart();
  if (!selectedDay || point.devices === 0) return;
  byId('dayStatus').textContent = 'Chargement…';
  try {
    const data = await api('/admin/activity-users?rows=devices&scope=' + scope + '&day=' + point.date, undefined, request.signal);
    if (request.signal.aborted) return;
    Object.assign(selectedDay, data);
    renderDay();
  } catch (error) {
    if (!request.signal.aborted) byId('dayStatus').textContent = error.message;
  }
}

async function refreshOverview() {
  overviewRequest?.abort();
  dayRequest?.abort();
  selectedDay = null;
  const request = new AbortController();
  overviewRequest = request;
  byId('activityError').textContent = '';
  try {
    overview = await api('/admin/overview?rows=devices&scope=' + byId('scope').value, undefined, request.signal);
    renderOverview();
  } catch (error) {
    if (!request.signal.aborted) byId('activityError').textContent = error.message;
  }
}

async function loadAccounts() {
  const status = byId('accountStatus');
  const next = byId('nextAccounts');
  status.textContent = 'Chargement…';
  next.disabled = true;
  try {
    await Promise.all(Object.entries(accountPages).filter(([,cursor]) => cursor !== null).map(async ([source,cursor]) => {
      const list = await api('/admin/users', {source, cursor});
      for (const account of list.accounts) {
        const earlier = directory.get(account.email);
        directory.set(account.email, {
          ...account,
          created: Math.min(account.created, earlier?.created ?? account.created),
          historicalCity: account.historicalCity || earlier?.historicalCity,
        });
      }
      accountPages[source] = list.cursor;
    }));
    const accounts = [...directory.values()].sort((a,b) => b.created-a.created || a.email.localeCompare(b.email));
    byId('accountRows').replaceChildren(...accounts.map(account =>
      row([account.email, day(account.created), account.historicalCity || '–'])));
    next.hidden = !Object.values(accountPages).some(cursor => cursor !== null);
    status.textContent = accounts.length ? '' : 'Aucun compte.';
  } catch (error) {
    status.textContent = error.message;
    next.hidden = false;
  } finally {
    next.disabled = false;
  }
}

// Le serveur ne renvoie le code complet qu’à la création.
const issuedGifts = new Map();
async function rememberGift(value) {
  const bytes = new TextEncoder().encode(value.replaceAll('-', ''));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  issuedGifts.set(Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join(''), value);
}

function copyGiftButton(parent, value) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Copier le code';
  const notice = document.createElement('span');
  notice.setAttribute('role', 'status');
  button.onclick = async () => {
    try {
      await navigator.clipboard.writeText(value);
      notice.textContent = 'Code copié !';
    } catch {
      const field = document.createElement('input');
      field.readOnly = true;
      field.value = value;
      field.setAttribute('aria-label', 'Code à copier manuellement');
      notice.replaceChildren('Copie automatique bloquée. Maintiens le doigt sur le code pour le copier.', field);
      field.focus();
      field.select();
    }
  };
  parent.append(button, notice);
}

function giftActions(code, duration, details, item) {
  const trigger = document.createElement('button');
  const label = code.label ? '••••-' + code.label : 'Code historique';
  const storageKey = 'cr.admin.gift.' + code.id;
  function readPrefs() {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey));
      return {title: typeof saved?.title === 'string' ? saved.title.slice(0,60) : '', favorite: saved?.favorite === true};
    } catch { return {title:'', favorite:false}; }
  }
  function updateRow() {
    const {title, favorite} = readPrefs();
    item.dataset.favorite = String(favorite);
    item.dataset.title = giftText(title);
    const display = (title ? title + ' · ' : '') + label;
    details.querySelector('strong').textContent = (favorite ? '★ ' : '') + display + ' · ' + duration;
    trigger.setAttribute('aria-label', 'Options du code ' + display);
  }
  trigger.type = 'button';
  trigger.className = 'gift-more';
  trigger.textContent = '•••';
  updateRow();
  trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.onclick = () => {
    const modal = document.createElement('dialog');
    modal.className = 'gift-dialog';
    modal.setAttribute('aria-labelledby', 'giftTitle');
    document.body.append(modal);
    modal.onclose = () => modal.remove();
    let busy = false;
    modal.oncancel = e => { if (busy) e.preventDefault(); };
    modal.onclick = e => {
      const r = modal.getBoundingClientRect();
      if (!busy && e.target === modal && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) modal.close();
    };
    function add(tag, text, parent = modal) {
      const node = document.createElement(tag);
      node.textContent = text;
      parent.append(node);
      return node;
    }
    function action(text, click, style = '') {
      const b = add('button', text);
      b.type = 'button';
      b.className = style;
      b.onclick = click;
      return b;
    }
    function header(text) {
      modal.replaceChildren();
      add('h2', text).id = 'giftTitle';
      action('×', () => modal.close(), 'gift-close').setAttribute('aria-label', 'Fermer');
    }
    function view() {
      const prefs = readPrefs();
      header(prefs.title ? prefs.title + ' · ' + label : label);
      const state = giftState(code);
      add('strong', state + (code.contest ? ' · Concours' : ''));
      const list = add('dl', '');
      for (const [k,v] of [
        ['Avantage', duration],
        ['Création', code.created == null ? 'Inconnue' : day(code.created)],
        ['Dernier jour d’activation', code.deadline == null ? 'Sans limite' : day(code.deadline - 1)],
        ['Utilisations restantes', fmt(code.usesLeft) + (code.maxUses == null ? '' : ' sur ' + fmt(code.maxUses))],
      ]) {
        add('dt', k, list);
        add('dd', v, list);
      }
      if (issuedGifts.has(code.id)) copyGiftButton(modal, issuedGifts.get(code.id));
      action(prefs.favorite ? '★ Retirer des favoris' : '☆ Ajouter aux favoris', () => save({favorite:!prefs.favorite}));
      action('Renommer', rename);
      action('Voir les activations', () => {
        modal.close();
        details.open = true;
        details.querySelector('summary').focus();
      });
      if (code.contest) add('p', 'Ce code est protégé car il a été attribué par concours.');
      else action('Supprimer le code', confirmRemoval, 'gift-danger');
    }
    function save(change) {
      const prefs = {...readPrefs(), ...change};
      try {
        if (prefs.title || prefs.favorite) localStorage.setItem(storageKey, JSON.stringify(prefs));
        else localStorage.removeItem(storageKey);
      } catch {
        add('p','Stockage du navigateur indisponible. Modification non enregistrée.').setAttribute('role','alert');
        return;
      }
      updateRow();
      modal.close();
      filterGifts();
      byId('giftPrefsStatus').textContent = 'Modification enregistrée dans ce navigateur.';
      if (item.hidden) giftSearch.focus();
    }
    function rename() {
      header('Renommer ' + label);
      const field = add('input', '');
      field.type = 'text';
      field.maxLength = 60;
      field.value = readPrefs().title;
      field.placeholder = 'Ex. Partenaires Lyon';
      field.setAttribute('aria-label','Nom du code');
      add('p','Ce nom reste dans ce navigateur. Le code à saisir reste identique. Vide le champ pour retirer le nom.');
      const submit = action('Enregistrer', () => save({title:field.value.trim()}), 'primary');
      action('Annuler', view);
      field.onkeydown = event => {
        if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); submit.click(); }
      };
      field.select();
      field.focus();
    }
    function confirmRemoval() {
      header('Supprimer ce code ?');
      add('strong', details.querySelector('strong').textContent);
      add('p', 'Le code disparaîtra de la liste et ne pourra plus être activé. Les avantages déjà accordés restent valables. Cette action est définitive.');
      action('Annuler', () => { view(); modal.querySelector('button').focus(); }).focus();
      const remove = action('Confirmer la suppression', async () => {
        if (busy) return;
        busy = true;
        for (const b of modal.querySelectorAll('button')) b.disabled = true;
        remove.textContent = 'Suppression…';
        try {
          const result = await api('/plus/gifts/delete', {id:code.id, usesLeft:code.usesLeft, confirm:true});
          if (!result.removed) throw Error('Suppression non confirmée.');
          issuedGifts.delete(code.id);
          try { localStorage.removeItem(storageKey); } catch {}
          modal.close();
          byId('giftResult').textContent = 'Code ' + label + ' supprimé.';
          item.remove();
          await loadGifts();
          byId('showGiftForm').focus();
        } catch (error) {
          busy = false;
          header('Suppression non confirmée');
          add('p', error.message).setAttribute('role','alert');
          action('Actualiser les codes', () => { modal.close(); loadGifts(); }).focus();
        }
      }, 'gift-danger');
    }
    view();
    modal.showModal();
  };
  return trigger;
}

const giftState = code => !code.usesLeft ? 'Épuisé' : code.deadline && code.deadline <= Date.now() ? 'Expiré' : 'Actif';
let giftFilter = '', giftOffset = null, giftBusy = false, giftVersion = 0;
const giftSearch = byId('giftSearch');
const giftFilters = byId('giftFilters');
const giftText = value => value.normalize('NFD').replace(/\p{M}/gu,'').toUpperCase();
function filterGifts() {
  const query = giftText(giftSearch.value.trim());
  let total = 0;
  for (const item of byId('giftList').children) {
    const match = item.dataset.label.endsWith(query) || item.dataset.title.includes(query);
    const selected = giftFilter === 'Favoris' ? item.dataset.favorite === 'true' :
      !giftFilter || item.dataset.state === giftFilter;
    item.hidden = !match || !selected;
    if (!item.hidden) total++;
  }
  if (!giftBusy && giftOffset !== null && (giftFilter || query)) return loadGifts(giftOffset);
  byId('giftCount').textContent = giftBusy ? 'Recherche en cours…' :
    total ? total + (total === 1 ? ' code' : ' codes') + (giftOffset === null ? '' : ' affichés') :
    (giftFilter || query ? 'Aucun code correspondant.' : 'Aucun code créé.');
}
function setGiftFilter(state) {
  giftFilter = state;
  for (const b of giftFilters.children) b.setAttribute('aria-pressed', String(b.dataset.state === state));
}
giftSearch.addEventListener('input', filterGifts);
for (const b of giftFilters.children) b.onclick = () => {
  setGiftFilter(b.dataset.state);
  filterGifts();
};

async function loadGifts(offset = 0) {
  const version = ++giftVersion;
  giftBusy = true;
  byId('nextGifts').hidden = true;
  const list = byId('giftList');
  if (offset === 0) list.replaceChildren();
  byId('giftCount').textContent = 'Chargement…';
  try {
    const {codes, next} = await api('/plus/gifts', {offset});
    if (version !== giftVersion) return;
    if (next !== null && (!Number.isSafeInteger(next) || next <= offset)) throw Error();
    for (const code of codes) {
      const item = document.createElement('li');
      item.dataset.label = (code.label || '').toUpperCase();
      item.dataset.state = giftState(code);
      const details = document.createElement('details');
      const summary = document.createElement('summary');
      const name = document.createElement('strong');
      const info = document.createElement('small');
      const people = document.createElement('ul');
      const nextUses = document.createElement('button');
      nextUses.type = 'button';
      nextUses.textContent = 'Utilisations suivantes';
      nextUses.hidden = true;
      let nextOffset = 0;
      let loaded = false;
      const duration = code.months === null ? 'Plus à vie' : code.months === 12 ? 'Plus pendant 1 an' : 'Plus pendant ' + code.months + ' mois';
      info.textContent = (code.created == null ? 'Date de création inconnue' : 'Créé le ' + day(code.created)) +
        ' · ' + (code.deadline == null ? 'Sans date limite' : 'Activation jusqu’au ' + day(code.deadline - 1)) +
        ' · ' + fmt(code.usesLeft) + ' utilisation(s) restante(s)';
      const badge = document.createElement('span');
      badge.className = 'gift-state';
      badge.textContent = item.dataset.state + (code.contest ? ' · Concours' : '');
      summary.append(badge, name, info);
      details.append(summary, people, nextUses);
      item.className = 'card gift-row'; item.append(details, giftActions(code, duration, details, item)); list.append(item);
      const loadUses = async () => {
        nextUses.hidden = true;
        try {
          const data = await api('/plus/gifts/uses', {id:code.id, offset:nextOffset});
          for (const use of data.uses) {
            const line = document.createElement('li');
            line.textContent = (use.email || 'Compte historique non identifié') + (use.used ? ' · ' + day(use.used) : '');
            people.append(line);
          }
          if (nextOffset === 0 && !data.uses.length) {
            const empty = document.createElement('li');
            empty.textContent = 'Aucune activation enregistrée.';
            people.append(empty);
          }
          loaded = true;
          nextOffset = data.next;
          nextUses.hidden = nextOffset === null;
        } catch (error) {
          byId('giftResult').textContent = error.message;
        }
      };
      details.addEventListener('toggle', () => { if (details.open && !loaded) loadUses(); });
      nextUses.addEventListener('click', loadUses);
    }
    giftOffset = next;
    giftBusy = false;
    byId('nextGifts').textContent = 'Codes suivants';
    byId('nextGifts').hidden = next === null;
    await filterGifts();
  } catch (error) {
    if (version !== giftVersion) return;
    giftOffset = offset;
    giftBusy = false;
    byId('giftCount').textContent = 'Chargement incomplet. Réessaie pour voir tous les codes.';
    byId('nextGifts').textContent = 'Réessayer';
    byId('nextGifts').hidden = false;
  }
}

byId('loginBox').addEventListener('submit', async event => {
  event.preventDefault();
  const field = byId('adminKey');
  key = field.value.trim();
  byId('submit').disabled = true;
  byId('loginErr').textContent = '';
  try {
    overview = await api('/admin/overview?rows=devices&scope=france');
    byId('scope').value = 'france';
    byId('dashboard').hidden = false;
    byId('scopeControl').hidden = false;
    byId('loginBox').hidden = true;
    renderOverview();
    if (typeof PasswordCredential === 'function' && navigator.credentials?.store) {
      navigator.credentials.store(new PasswordCredential({id:'admin', password:key})).catch(() => {});
    }
  } catch (error) {
    key = undefined;
    byId('loginErr').textContent = error.message;
  } finally {
    field.value = '';
    byId('submit').disabled = false;
  }
});

for (const button of document.querySelectorAll('[data-panel]')) button.addEventListener('click', () => {
  const activity = button.dataset.panel === 'activity';
  byId('activity').hidden = !activity;
  byId('gifts').hidden = button.dataset.panel !== 'gifts';
  byId('contest').hidden = button.dataset.panel !== 'contest';
  byId('scopeControl').hidden = !activity;
  for (const tab of document.querySelectorAll('[data-panel]')) tab.setAttribute('aria-pressed', String(tab === button));
  if (activity) renderChart();
  else if (button.dataset.panel === 'contest') loadContest();
  else if (!byId('giftList').children.length) loadGifts();
});
for (const button of document.querySelectorAll('[data-range]')) button.addEventListener('click', () => {
  range = button.dataset.range;
  for (const option of document.querySelectorAll('[data-range]')) option.setAttribute('aria-pressed', String(option === button));
  renderChart();
});
for (const button of document.querySelectorAll('[data-metric]')) button.addEventListener('click', () => {
  button.setAttribute('aria-pressed', String(button.getAttribute('aria-pressed') !== 'true'));
  renderOverview();
});
byId('scope').addEventListener('change', () => {
  refreshOverview();
  if (byId('activityRanking').open) loadRanking();
});
byId('activityRanking').addEventListener('toggle', event => { if (event.currentTarget.open) loadRanking(); });
byId('rankingYear').addEventListener('change', loadRanking);
byId('accountDirectory').addEventListener('toggle', event => {
  if (event.currentTarget.open && !directory.size && !byId('nextAccounts').disabled) loadAccounts();
});
byId('nextAccounts').addEventListener('click', loadAccounts);
const chart = byId('trendChart');
chart.addEventListener('click', event => {
  if (!chartPoints.length || overviewRequest?.signal.aborted) return;
  const x = event.clientX - chart.getBoundingClientRect().left;
  const nearest = chartPoints.reduce((best, point) => Math.abs(point.x-x) < Math.abs(best.x-x) ? point : best);
  selectDay(nearest);
});
chart.addEventListener('keydown', event => {
  if (!['ArrowLeft','ArrowRight'].includes(event.key) || !chartPoints.length) return;
  event.preventDefault();
  const index = chartPoints.findIndex(point => point.date === (selectedDay?.date || overview.today));
  const next = Math.max(0, Math.min(chartPoints.length-1, (index < 0 ? chartPoints.length-1 : index) +
    (event.key === 'ArrowLeft' ? -1 : 1)));
  selectDay(chartPoints[next]);
});
byId('nextPeople').addEventListener('click', async event => {
  const button = event.currentTarget;
  const current = selectedDay || overview;
  const date = selectedDay?.date || overview.today;
  const scope = byId('scope').value;
  button.disabled = true;
  try {
    const query = new URLSearchParams({rows:'devices', scope, day:date, offset:current.peopleNext});
    const data = await api('/admin/activity-users?' + query);
    if ((selectedDay || overview) !== current || scope !== byId('scope').value) return;
    current.people.push(...data.people);
    current.peopleNext = data.peopleNext;
    renderDay();
  } catch (error) {
    byId('dayStatus').textContent = error.message;
  } finally {
    button.disabled = false;
  }
});
byId('nextGifts').addEventListener('click', () => loadGifts(giftOffset));
byId('showGiftForm').addEventListener('click', event => {
  const form = byId('giftForm');
  form.hidden = !form.hidden;
  event.currentTarget.setAttribute('aria-expanded', String(!form.hidden));
  if (!form.hidden) byId('months').focus();
});
byId('giftForm').addEventListener('submit', async event => {
  event.preventDefault();
  const submit = byId('issue');
  if (submit.disabled) return;
  submit.disabled = true;
  const data = Object.fromEntries(new FormData(event.currentTarget));
  const status = byId('giftResult');
  status.textContent = 'Création du code…';
  try {
    const gift = await api('/plus/issue', {months:data.months === 'lifetime' ? null : Number(data.months),
      maxUses:Number(data.uses), deadline:data.deadline ? Date.parse(data.deadline + 'T00:00:00Z') + 86400000 : null});
    status.textContent = 'Code créé · ' + gift.code + ' ';
    copyGiftButton(status, gift.code);
    status.append(' Copie-le avant de fermer ou d’actualiser cette page.');
    try { await rememberGift(gift.code); } catch { /* La copie directe reste disponible. */ }
    byId('giftForm').hidden = true;
    byId('showGiftForm').setAttribute('aria-expanded', 'false');
    giftSearch.value = '';
    setGiftFilter('');
    await loadGifts();
  } catch (error) {
    status.textContent = error.message;
  } finally {
    submit.disabled = false;
  }
});
window.addEventListener('resize', renderChart);


let contestNext = null;
let contestRequest = 0;
const contestStates = {
  disabled: 'Mode manuel. Vérifie chaque pseudo dans les abonnés Instagram avant de le valider.',
  scheduled: 'Édition configurée pour une vérification automatique après la clôture.',
  not_started: 'Aucun contrôle enregistré depuis la clôture.',
  expired: 'Le délai de vérification automatique est terminé. Contrôle manuel nécessaire.',
  waiting: 'En attente d’un relevé Instagram complet et récent.',
  unavailable: 'Échec du dernier contrôle automatique. Vérifie le service privé.',
  configuration: 'Vérifie la configuration du service Instagram et de l’envoi des codes.',
  review: 'Tirage suspendu. Vérifie les validations manuelles et la liste des participants.',
  no_eligible: 'Aucune participation admissible au dernier contrôle.',
  empty: 'Aucune inscription au dernier contrôle.'
};

async function loadContest(offset = 0) {
  const current = ++contestRequest;
  const status = byId('contestStatus');
  status.textContent = '';
  const feedback = byId('contestFeedback');
  const list = byId('contestList');
  byId('contestDraw').hidden = byId('contestSend').hidden = byId('contestNext').hidden = true;
  feedback.textContent = 'Chargement…';
  try {
    const data = await api('/plus/contest/admin', {offset});
    if (current !== contestRequest) return;
    if (!offset) list.replaceChildren();
    for (const entry of data.entries) {
      const item = document.createElement('li');
      const label = document.createElement('label');
      const verified = document.createElement('input');
      verified.type = 'checkbox';
      verified.checked = Boolean(entry.verified);
      verified.disabled = Boolean(data.winner);
      label.append(verified, ' ' + entry.name + ' · Instagram @' + entry.instagram);
      item.append(label);
      list.append(item);
      verified.addEventListener('change', async () => {
        verified.disabled = true;
        try {
          await api('/plus/contest/verify', {account:entry.account, verified:verified.checked});
          feedback.textContent = 'Vérification enregistrée.';
        } catch (error) {
          verified.checked = !verified.checked;
          feedback.textContent = error.message;
        } finally {
          verified.disabled = false;
        }
      });
    }
    if (!data.winner) {
      status.textContent = contestStates[data.automation] || 'État automatique indisponible. Vérifie les abonnements avant le tirage.';
      if (data.lastCheck) status.textContent += ' Dernier contrôle le ' + new Date(data.lastCheck).toLocaleString('fr-FR', {
        timeZone:'Europe/Paris', dateStyle:'short', timeStyle:'short'
      }) + ' (Paris).';
    } else if (data.winner.delivery === 'pending' && !data.mailEnabled) {
      status.textContent = 'Envoi du code désactivé. Vérifie la configuration mail.';
    }
    const delivery = {pending:'e-mail à envoyer', sending:'envoi en cours', sent:'e-mail accepté par Brevo',
      review:'envoi à vérifier dans Brevo', removed:'compte supprimé'};
    byId('contestWinner').textContent = data.winner
      ? 'Résultat · ' + (data.winner.name || 'Compte supprimé') + ' · ' + delivery[data.winner.delivery] : '';
    byId('contestDraw').hidden = !data.canDraw || Boolean(data.winner);
    byId('contestSend').hidden = !data.mailEnabled || data.winner?.delivery !== 'pending';
    contestNext = data.next;
    byId('contestNext').hidden = contestNext === null;
    feedback.textContent = list.children.length ? '' : 'Aucune participation enregistrée.';
  } catch (error) {
    if (current !== contestRequest) return;
    list.replaceChildren();
    byId('contestWinner').textContent = '';
    feedback.textContent = error.message;
  }
}

byId('contestRefresh').addEventListener('click', () => loadContest());
byId('contestNext').addEventListener('click', () => loadContest(contestNext));
for (const [id, action, confirmText] of [
  ['contestDraw', 'draw', 'Tirer une personne au sort parmi les participations vérifiées ?'],
  ['contestSend', 'send', 'Envoyer le code cadeau par e-mail au compte gagnant ?'],
]) {
  const button = byId(id);
  button.addEventListener('click', async () => {
    if (!window.confirm(confirmText)) return;
    button.disabled = true;
    try {
      await api('/plus/contest/' + action, {});
      await loadContest();
    } catch (error) {
      await loadContest();
      byId('contestFeedback').textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });
}
