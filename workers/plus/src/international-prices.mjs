import {LedgerError} from './features.mjs';

export const countryFuels = {
  espagne:{GasoleoA:'gasoleoA_prix', GasoleoPremium:'gasoleoPremium_prix',
    Gasolina95:'gasolina95_prix', Gasolina98:'gasolina98_prix', GLP:'glp_prix'},
  italie:{benzina:'benzina_prix', gasolio:'gasolio_prix', gpl:'gpl_prix', metano:'metano_prix'},
};

export async function internationalPrices(country, point, radius, load = fetch) {
  const path = {espagne:'/es', italie:'/it'}[country];
  if (!path) throw new LedgerError('advanced_input_invalid');
  const url = new URL(path, 'https://carburant-proxy.emilienzabukovec09.workers.dev');
  url.search = new URLSearchParams({lat:point.lat, lon:point.lon, dist:radius, limit:100});
  const response = await load(url, {redirect:'manual', signal:AbortSignal.timeout(12000)});
  if (!response.ok) throw new LedgerError('advanced_service_unavailable', 503);
  const data = await response.json();
  if (!Array.isArray(data.results) || data.erreur) throw new LedgerError('advanced_service_unavailable', 503);
  return data;
}
