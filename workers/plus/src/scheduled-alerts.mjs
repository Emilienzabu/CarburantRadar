import {alertDeliveryEnabled} from './alert-delivery-mode.mjs';
import {italianAlertPrices} from './italian-alert-prices.mjs';
import {handleEspagne} from './legacy-prices.mjs';

const fuelFields = {
  Gazole: 'gazole_prix', SP95: 'sp95_prix', SP98: 'sp98_prix', E10: 'e10_prix', E85: 'e85_prix', GPLc: 'gplc_prix',
  GasoleoA: 'gasoleoA_prix', GasoleoPremium: 'gasoleoPremium_prix', Gasolina95: 'gasolina95_prix',
  Gasolina98: 'gasolina98_prix', GLP: 'glp_prix', benzina: 'benzina_prix', gasolio: 'gasolio_prix',
  gpl: 'gpl_prix', metano: 'metano_prix',
};

async function stationsFor(alert, env) {
  const {lat, lon, rayon} = alert;
  if (alert.country === 'espagne' && env.PLUS_ALERTS_ES_LIVE === '1') {
    const url = new URL('/es', 'https://price-service.internal');
    url.search = new URLSearchParams({lat, lon, dist: rayon, limit: 16000});
    const response = await handleEspagne(new Request(url));
    if (!response.ok) return [];
    const data = await response.json();
    if (data.partial || (data.source === 'official_snapshot' &&
        !(Date.now() - Date.parse(data.observedAt) < 26 * 3600000))) return [];
    return data.results || [];
  }
  if (alert.country === 'italie' && env.PLUS_ALERTS_IT_LIVE === '1') return italianAlertPrices(alert);
  if (alert.country && alert.country !== 'france') {
    // Non-French delivery remains fail-closed until the private price
    // service and explicit notification authorization are configured.
    if (!env.PRICE_SERVICE || !['espagne', 'italie'].includes(alert.country)) return [];
    const url = new URL(alert.country === 'espagne' ? '/es' : '/it', 'https://price-service.internal');
    url.search = new URLSearchParams({lat, lon, dist: rayon, limit: 100});
    const result = await env.PRICE_SERVICE.fetch(url);
    return result.ok ? (await result.json()).results || [] : [];
  }
  const url = new URL('https://data.economie.gouv.fr/api/explore/v2.1/catalog/datasets/prix-des-carburants-en-france-flux-instantane-v2/records');
  url.searchParams.set('limit', '100');
  url.searchParams.set('where', `within_distance(geom,geom'POINT(${lon} ${lat})',${rayon * 1000}m)`);
  const response = await fetch(url, {signal: AbortSignal.timeout(8000)});
  if (!response.ok) return [];
  return (await response.json()).results || [];
}

async function call(env, path, data) {
  const response = await env.PLUS.fetch('https://plus.internal/scheduled/' + path, {
    method: 'POST', headers: {authorization: 'Bearer ' + env.PLUS_ADMIN_TOKEN, 'content-type': 'application/json'},
    body: JSON.stringify(data),
  });
  if (!response.ok) throw new Error('PLUS extra alerts: ' + response.status);
  return response.json();
}

export async function* scheduledAlertPages(env) {
  let cursor = null;
  do {
    const page = await call(env, 'alerts', {cursor});
    yield page.alerts;
    cursor = page.cursor;
  } while (cursor);
}

export async function deliverExtraAlerts(env, sendNotification, loadStations = stationsFor,
  pages = scheduledAlertPages(env)) {
  if (!alertDeliveryEnabled(env) || !env.PLUS || !env.PLUS_ADMIN_TOKEN) return;
  const zones = new Map();
  for await (const alerts of pages) {
    for (const alert of alerts) {
      if (!alertDeliveryEnabled(env, alert.country || 'france')) continue;
      const key = [alert.country || 'france', alert.lat, alert.lon, alert.rayon].join(',');
      if (!zones.has(key)) zones.set(key, Promise.resolve().then(() => loadStations(alert, env)).catch(() => []));
      const field = fuelFields[alert.carburant];
      const rows = (await zones.get(key)).map(station => ({station, price: Number(station[field])}))
        .filter(row => Number.isFinite(row.price) && row.price > 0);
      if (rows.length < 2) continue;
      const average = rows.reduce((total, row) => total + row.price, 0) / rows.length;
      const best = rows.reduce((min, row) => row.price < min.price ? row : min);
      const percent = (average - best.price) * 100 / average;
      if (percent < alert.seuil || !best.station.id ||
          !Number.isFinite(best.station.geom?.lat) || !Number.isFinite(best.station.geom?.lon)) continue;
      const {account, id} = alert;
      const endpoint = alert.sub.endpoint;
      if (!(await call(env, 'reserve', {account, id, endpoint})).reserved) continue;
      const {station} = best;
      const fuel = {GasoleoA: 'Diésel', GasoleoPremium: 'Diésel prémium', Gasolina95: 'Gasolina 95',
        Gasolina98: 'Gasolina 98'}[alert.carburant] || alert.carburant;
      const fallback = {espagne:'Gasolinera',italie:'Distributore'}[alert.country] || 'Station-service';
      const unit = alert.carburant === 'metano' ? 'kg' : 'L';
      const result = await sendNotification(alert.sub, '⛽ ' + alert.name,
        `${fuel} · ${best.price.toFixed(3).replace('.', ',')} €/${unit} · ${station.adresse || station.ville || fallback}`,
        env, {stationId: String(station.id), lat: station.geom.lat, lon: station.geom.lon,
          carburant: alert.carburant, country: alert.country || 'france'});
      if (result?.expire) await call(env, 'remove', {account, id, endpoint});
    }
  }
}
