(() => {
  const language = document.documentElement.lang;
  const text = {
    es: {locate:'Localizarme', search:'Buscar gasolineras', refresh:'Actualizar', busy:'Buscando…',
      address:'Introduce una dirección o ciudad.', notFound:'Dirección no encontrada.',
      destination:'Indica un destino.', credits:'1 crédito · 10 min', low:'No tienes créditos disponibles.',
      confirm:'Usar 1 crédito para comparar las estaciones de esta ruta', missing:'No hay suficientes estaciones con precios para comparar.',
      unavailable:'El servicio no está disponible. Vuelve a intentarlo.', results:'Estaciones en la ruta', gps:'No se pudo obtener tu ubicación.'},
    it: {locate:'Localizzami', search:'Cerca distributori', refresh:'Aggiorna', busy:'Ricerca in corso…',
      address:'Inserisci un indirizzo o una città.', notFound:'Indirizzo non trovato.',
      destination:'Inserisci una destinazione.', credits:'1 credito · 10 min', low:'Non hai crediti disponibili.',
      confirm:'Usa 1 credito per confrontare i distributori lungo il percorso', missing:'Dati insufficienti per confrontare i distributori.',
      unavailable:'Servizio non disponibile. Riprova.', results:'Distributori sul percorso', gps:'Impossibile ottenere la posizione.'},
  }[language];
  if (!text) return;

  const radar = document.getElementById('locBtn');
  const address = document.getElementById('crRadarAddressInput');
  const origin = document.getElementById('trajetOrigine');
  const originGroup = document.getElementById('trajetOrigineWrap');
  const trip = document.getElementById('trajetBtn');
  const destination = document.getElementById('trajetDest');
  const country = language === 'es' ? 'espagne' : 'italie';
  let balance, balanceToken, receivedAt;
  const managed = window.CR_ACCOUNT_MIGRATION && window.crCreditIdentity;
  const radarNote = document.createElement('p');
  radarNote.className = 'cr-local-credit-note';
  radarNote.textContent = text.credits;
  if (managed) radar.after(radarNote);
  const localClock = () => (balance?.serverTime || Date.now()) + (balance ? performance.now() - receivedAt : 0);
  const canSearch = () => !!balance && balanceToken === window.crCreditIdentity.current() &&
    (balance.plus.active || balance.radar?.expires > localClock());

  function updateRadarNote() {
    radarNote.hidden = !!balance?.plus.active;
    const time = Math.max(0, Math.ceil(((balance?.radar?.expires || 0) - localClock()) / 1000));
    radarNote.textContent = time ? Math.floor(time / 60) + ':' + String(time % 60).padStart(2, '0') : text.credits;
  }

  async function creditRequest(action, data = {}, timeout = 20000) {
    const token = await window.crCreditIdentity.ensure();
    const response = await fetch(window.PROXY + '/plus/' + action, {
      method:'POST', headers:{'Content-Type':'application/json', Authorization:'Bearer ' + token},
      body:JSON.stringify(data), signal:AbortSignal.timeout(timeout),
    });
    const result = await response.json();
    if (token !== window.crCreditIdentity.current()) throw new Error('account_changed');
    if (!response.ok) throw new Error(result.error);
    window.dispatchEvent(new CustomEvent('cr-international-credit-state', {detail:result}));
    return result;
  }

  if (managed) {
    window.addEventListener('cr-international-credit-state', event => {
      balance = event.detail;
      balanceToken = window.crCreditIdentity.current();
      receivedAt = performance.now();
      updateRadarNote();
    });
    window.addEventListener('cr-account-updated', () => {
      if (balanceToken !== window.crCreditIdentity.current()) { balance = null; updateRadarNote(); }
    });
    setInterval(updateRadarNote, 1000);
    window.crInternationalBalance = {
      canSearch,
      radar: (params, activate) => creditRequest('radar', {params, activate}),
      showError(error) {
        if (error.message !== 'credits_insufficient') return false;
        sstat(text.low);
        return true;
      },
    };
    if (window.crCreditIdentity.current()) void creditRequest('status').catch(() => {});
  }

  const publicPricesPath = language === 'es' ? '/es' : '/it';
  if (managed) window.showStationFromNotification = async (id, lat, lon) => {
    showPage('radar');
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) { sstat(text.missing); return; }
    try {
      const url = new URL(publicPricesPath, window.PROXY);
      url.search = new URLSearchParams({lat,lon,dist:5,limit:100});
      const response = await fetch(url,{signal:AbortSignal.timeout(12000)});
      if (!response.ok) throw new Error();
      const raw = await response.json();
      const station = raw.results.find(row => String(row.id) === String(id));
      if (!station) { sstat(text.missing); return; }
      const card = document.createElement('section');
      card.className = 'card best';
      const name = document.createElement('strong');
      name.textContent = station.adresse || station.ville;
      const link = document.createElement('a');
      link.className = 'go';
      link.href = getNavigationUrl(lat,lon);
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = language === 'es' ? 'Ir a la estación' : 'Vai al distributore';
      card.append(name,link);
      document.getElementById('content').replaceChildren(card);
    } catch { sstat(text.unavailable); }
  };
  let radarSource = 'gps';
  let radarAddressUsed = false;
  const locateWithGps = window.locate;

  async function geocode(query) {
    if (!query.trim()) throw new Error(text.address);
    const url = new URL('https://nominatim.openstreetmap.org/search');
    url.search = new URLSearchParams({q:query.trim(), countrycodes:language, limit:1, format:'json', 'accept-language':language});
    const response = await fetch(url, {signal:AbortSignal.timeout(10000)});
    if (!response.ok) throw new Error(text.notFound);
    const [point] = await response.json();
    if (!point) throw new Error(text.notFound);
    const coordinates = [Number(point.lat), Number(point.lon)];
    if (!coordinates.every(Number.isFinite)) throw new Error(text.notFound);
    return coordinates;
  }

  window.locate = async () => {
    if (radarSource === 'gps') {
      radarAddressUsed = false;
      return locateWithGps();
    }
    const query = address.value;
    radar.disabled = true;
    radar.textContent = text.busy;
    try {
      const coordinates = await geocode(query);
      if (radarSource !== 'address' || query !== address.value) return;
      [la, lo] = coordinates;
      radarAddressUsed = true;
      if (window.map) map.setView(coordinates, 13);
      load(true);
    } catch (error) {
      sstat(error.message === text.address ? text.address : text.notFound);
    } finally {
      radar.disabled = false;
      radar.textContent = radarSource === 'address' ? text.search : text.locate;
    }
  };

  const sourceButtons = [...document.querySelectorAll('[data-radar-source]')];
  for (const button of sourceButtons) {
    button.addEventListener('click', () => {
      radarSource = button.dataset.radarSource;
      for (const option of sourceButtons) option.setAttribute('aria-pressed', String(option === button));
      document.getElementById('crRadarAddress').hidden = radarSource !== 'address';
      radar.textContent = radarSource === 'address' ? text.search : text.locate;
      if (radarSource === 'address') address.focus();
    });
  }

  window.crMapRecenter = () => {
    if (!window.map) return;
    if (!radarAddressUsed && Number.isFinite(la) && Number.isFinite(lo)) {
      map.setView([la, lo], 13);
      return;
    }
    obtainGps().then(([lat, lon]) => {
      if (!radarAddressUsed) { la = lat; lo = lon; }
      map.setView([lat, lon], 13);
    }).catch(() => crUi.notify({type:'error', message:text.gps}));
  };

  function obtainGps() {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) { reject(new Error(text.gps)); return; }
      navigator.geolocation.getCurrentPosition(
        ({coords}) => resolve([coords.latitude, coords.longitude]),
        () => reject(new Error(text.gps)), {enableHighAccuracy:true, timeout:30000}
      );
    });
  }

  document.querySelectorAll('[name="trajetDepart"]').forEach(button => {
    button.addEventListener('change', () => {
      originGroup.hidden = button.value !== 'adresse';
      if (!originGroup.hidden) origin.focus();
    });
  });

  window.lancerTrajet = async () => {
    if (trip.disabled) return;
    const dest = destination.value.trim();
    if (!dest) {
      crUi.notify({type:'error', message:text.destination});
      destination.focus();
      return;
    }
    const label = trip.textContent;
    trip.disabled = true;
    trip.textContent = text.busy;
    try {
      const coordinates = !originGroup.hidden ? await geocode(origin.value)
        : !radarAddressUsed && Number.isFinite(la) && Number.isFinite(lo) ? [la, lo] : await obtainGps();
      if (!managed) {
        lancerTrajetSuite(dest, ...coordinates);
        return;
      }
      const target = trajetDestCoords ? [trajetDestCoords.lat, trajetDestCoords.lon] : await geocode(dest);
      trajetDestLat = Number(target[0]); trajetDestLon = Number(target[1]);
      const vehicle = window.crActiveVehicle?.();
      const fill = Number(document.querySelector('#crVehicleBar2 input[type=range]')?.value || 80) / 100;
      const params = {country, origin:{lat:coordinates[0],lon:coordinates[1]},
        destination:{lat:trajetDestLat,lon:trajetDestLon}, fuel:document.getElementById('trajetCarb').value,
        liters:(vehicle?.reservoir || 50) * fill, consumption:vehicle?.conso || 6};
      const token = await window.crCreditIdentity.ensure();
      let state = await creditRequest('trip/available', {params});
      if (!state.result) {
        if (!state.plus.active && state.credits < 1) throw new Error('credits_insufficient');
        if (!state.plus.active && !await crUi.confirm({title:text.confirm,confirmLabel:language==='es'?'Continuar':'Continua'})) return;
        if (token !== window.crCreditIdentity.current() || pageActuelle() !== 'trajet') return;
        state = await creditRequest('trip', {params,id:crypto.randomUUID(),confirm:true}, 55000);
      }
      if (pageActuelle() === 'trajet') renderTrip(state.result, params);
    } catch (error) {
      const message = {credits_insufficient:text.low, advanced_no_data:text.missing}[error.message] ||
        ([text.address,text.gps,text.notFound].includes(error.message) ? error.message : text.unavailable);
      crUi.notify({type:'error', message});
    } finally {
      if (managed || trip.textContent === text.busy) {
        trip.textContent = label;
        trip.disabled = false;
      }
    }
  };

  function renderTrip(result, params) {
    const container = document.getElementById('trajetResult');
    const heading = document.createElement('h2');
    heading.textContent = text.results;
    container.replaceChildren(heading);
    const stations = new Map(result.choices.map(({station}) => [station.id, station]));
    const priceUnit = params.fuel === 'metano' ? 'kg' : 'L';
    for (const station of stations.values()) {
      const row = document.createElement('a');
      row.className = 'cr-trip-option';
      row.href = getNavigationUrlWithWaypoints(params.origin.lat, params.origin.lon, station.lat, station.lon,
        params.destination.lat + ',' + params.destination.lon);
      row.target = '_blank';
      row.rel = 'noopener noreferrer';
      const name = document.createElement('strong');
      name.textContent = station.address || station.city;
      const cost = document.createElement('span');
      cost.textContent = station.price.toFixed(3) + ' €/' + priceUnit + ' · +' + Math.round(station.minutes) +
        ' min · ' + station.total.toFixed(2) + ' €';
      row.append(name,cost);
      container.append(row);
    }
    const favorite = document.createElement('button');
    favorite.className = 'add-btn';
    favorite.type = 'button';
    favorite.textContent = language === 'es' ? 'Añadir el destino a favoritos' : 'Aggiungi la destinazione ai preferiti';
    favorite.onclick = enregistrerDestinationFavorite;
    container.append(favorite);
  }

  for (const [input, action] of [[address, window.locate], [origin, window.lancerTrajet]]) {
    input.addEventListener('keydown', event => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      if (!(input === address ? radar.disabled : trip.disabled)) action();
    });
  }
})();
