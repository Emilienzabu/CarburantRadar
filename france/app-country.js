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
  if (managed && !window.CR_FREE_ACCESS) radar.after(radarNote);
  const localClock = () => (balance?.serverTime || Date.now()) + (balance ? performance.now() - receivedAt : 0);
  const canSearch = () => window.CR_FREE_ACCESS || !!balance && balanceToken === window.crCreditIdentity.current() &&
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
    if (!window.CR_FREE_ACCESS) setInterval(updateRadarNote, 1000);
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
  let savedRadarOrigin;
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
    if (!query.trim()) {
      sstat(text.address);
      window.crOpenRadarAddress?.();
      return;
    }
    radar.disabled = true;
    radar.textContent = text.busy;
    try {
      const coordinates = savedRadarOrigin?.name === query
        ? [savedRadarOrigin.lat,savedRadarOrigin.lon] : await geocode(query);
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

  window.crRadarUseSavedOrigin = point => {
    savedRadarOrigin = point;
    radarSource = 'address';
    [la,lo]=[point.lat,point.lon];
    radarAddressUsed=true;
    if(window.map)map.setView([la,lo],13);
    if(!managed||canSearch())load();
  };
  window.crRadarResolveAddress = async () => {
    const name=address.value;
    try {
      const [lat,lon]=await geocode(name);
      if(radarSource!=='address'||address.value!==name)return false;
      window.crRadarUseSavedOrigin({name,lat,lon});
      return true;
    } catch (error) {
      crUi.notify({type:'error',message:error.message===text.address?text.address:text.notFound});
      return false;
    }
  };
  address.addEventListener('input',()=>{savedRadarOrigin=null;});
  const sourceButtons = [...document.querySelectorAll('[data-radar-source]')];
  function chooseRadarSource(source) {
    radarSource = source;
    for (const option of sourceButtons) option.setAttribute('aria-pressed', String(option.dataset.radarSource === source));
    document.getElementById('crRadarAddress').hidden = source !== 'address';
    radar.textContent = source === 'address' ? text.search : text.locate;
  }
  window.crRestoreRadarAddress = () => chooseRadarSource('address');
  for (const button of sourceButtons) {
    button.addEventListener('click', () => {
      chooseRadarSource(button.dataset.radarSource);
      if (radarSource === 'address' && !address.closest('dialog')) address.focus();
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

  const routeProviders = ['https://router.project-osrm.org/route/v1/driving/',
    'https://routing.openstreetmap.de/routed-car/route/v1/driving/'];

  async function road(points, geometry, provider) {
    const path = points.map(point => point.lon + ',' + point.lat).join(';');
    const url = provider + path + (geometry ? '?overview=simplified&geometries=geojson' : '?overview=false');
    const response = await fetch(url,{signal:AbortSignal.timeout(9000)});
    if (!response.ok) throw new Error('trip_route_unavailable');
    const route = (await response.json()).routes?.[0];
    if (!Number.isFinite(route?.distance) || !Number.isFinite(route.duration) ||
        (geometry && !(route.geometry?.coordinates?.length >= 2))) throw new Error('trip_route_unavailable');
    return route;
  }

  async function compareTrip(params) {
    let base, provider;
    for (const candidate of routeProviders) {
      try { base = await road([params.origin,params.destination], true, candidate); provider = candidate; break; }
      catch { /* The other routing service can still respond. */ }
    }
    const line = base?.geometry?.coordinates;
    if (!Array.isArray(line) || line.length < 2) throw new Error('trip_route_unavailable');
    const distances = [0];
    for (let i=1;i<line.length;i++) {
      distances.push(distances[i-1] + hv(line[i-1][1],line[i-1][0],line[i][1],line[i][0]));
    }
    const samples = new Set([0,line.length-1]);
    const length = distances.at(-1), count = Math.min(7,Math.max(2,Math.ceil(base.distance/20000)+1));
    for (let i=1;i<count-1;i++) {
      const index = distances.findIndex(distance => distance >= length*i/(count-1));
      if (index >= 0) samples.add(index);
    }
    const pricePoints = [...samples].map(index => ({lat:line[index][1],lon:line[index][0]}));
    const zones = await Promise.allSettled(pricePoints.map(async point => {
      const url = new URL(publicPricesPath,window.PROXY);
      url.search = new URLSearchParams({...point,dist:9,limit:100});
      const response = await fetch(url,{signal:AbortSignal.timeout(12000)});
      if (!response.ok) throw new Error('trip_station_prices_unavailable');
      const data = await response.json();
      if (!Array.isArray(data.results)) throw new Error('trip_station_prices_unavailable');
      return data.results;
    }));
    if (zones.every(zone => zone.status === 'rejected')) throw new Error('trip_station_prices_unavailable');
    const field = window.PK[params.fuel], candidates = new Map();
    for (const zone of zones) {
      if (zone.status !== 'fulfilled') continue;
      for (const row of zone.value) {
        const {lat,lon} = row.geom || {}, price = Number(row[field]);
        if (row.id == null || !Number.isFinite(lat) || !Number.isFinite(lon) || !(price > 0 && price < 10)) continue;
        const distance = Math.min(...pricePoints.map(point => hv(point.lat,point.lon,lat,lon)));
        candidates.set(String(row.id),{id:String(row.id),lat,lon,distance,rank:price*(params.liters+distance*params.consumption/100)});
      }
    }
    const byPrice = [...candidates.values()].sort((a,b) => a.rank-b.rank);
    const nearby = [...byPrice].sort((a,b) => a.distance-b.distance);
    const best = [...new Set([...byPrice.slice(0,2), ...nearby.slice(0,2), ...byPrice])].slice(0,8);
    const stations = [];
    for (let offset=0;offset<best.length && stations.length<4;offset+=2) {
      const batch = await Promise.allSettled(best.slice(offset,offset+2).map(async station => {
        const route = await road([params.origin,station,params.destination],false,provider);
        return {id:station.id,lat:station.lat,lon:station.lon,
          km:Math.max(0,route.distance-base.distance)/1000,minutes:Math.max(0,route.duration-base.duration)/60};
      }));
      for (const item of batch) if (item.status === 'fulfilled') stations.push(item.value);
    }
    if (stations.length < 2) throw new Error('advanced_no_data');
    return {direct:{km:base.distance/1000,minutes:base.duration/60},stations:stations.slice(0,4)};
  }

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
        if (!window.CR_FREE_ACCESS && !state.plus.active && state.credits < 1) throw new Error('credits_insufficient');
        if (!window.CR_FREE_ACCESS && !state.plus.active && !await crUi.confirm({title:text.confirm,confirmLabel:language==='es'?'Continuar':'Continua'})) return;
        if (token !== window.crCreditIdentity.current() || pageActuelle() !== 'trajet') return;
        const comparison = await compareTrip(params);
        if (token !== window.crCreditIdentity.current() || pageActuelle() !== 'trajet') return;
        state = await creditRequest('trip/complete', {params,id:crypto.randomUUID(),confirm:true,comparison}, 25000);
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
    const note = document.createElement('p');
    note.textContent = language === 'es'
      ? 'Para recomendar un desvío de 4 min, el ahorro debe superar 1 €. El coste solo incluye combustible.'
      : 'Per consigliare una deviazione di 4 min, il risparmio deve superare 1 €. Il costo include solo il carburante.';
    container.append(note);
    for (const station of [...stations.values()].sort(window.crCompareTrip)) {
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
