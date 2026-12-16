(() => {
  const language = document.documentElement.lang;
  const text = {
    es: {locate:'Localizarme', search:'Buscar gasolineras', refresh:'Actualizar', busy:'Buscando…',
      address:'Introduce una dirección o ciudad.', notFound:'Dirección no encontrada.',
      destination:'Indica un destino.', gps:'No se pudo obtener tu ubicación.'},
    it: {locate:'Localizzami', search:'Cerca distributori', refresh:'Aggiorna', busy:'Ricerca in corso…',
      address:'Inserisci un indirizzo o una città.', notFound:'Indirizzo non trovato.',
      destination:'Inserisci una destinazione.', gps:'Impossibile ottenere la posizione.'},
  }[language];
  if (!text) return;

  const radar = document.getElementById('locBtn');
  const address = document.getElementById('crRadarAddressInput');
  const origin = document.getElementById('trajetOrigine');
  const originGroup = document.getElementById('trajetOrigineWrap');
  const trip = document.getElementById('trajetBtn');
  const destination = document.getElementById('trajetDest');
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
      load();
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
      lancerTrajetSuite(dest, ...coordinates);
    } catch (error) {
      crUi.notify({type:'error', message:[text.address,text.gps].includes(error.message) ? error.message : text.notFound});
      trip.textContent = label;
      trip.disabled = false;
    }
  };

  for (const [input, action] of [[address, window.locate], [origin, window.lancerTrajet]]) {
    input.addEventListener('keydown', event => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      if (!(input === address ? radar.disabled : trip.disabled)) action();
    });
  }
})();
