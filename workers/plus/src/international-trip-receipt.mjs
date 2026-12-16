import {LedgerError} from './features.mjs';
import {countryFuels, internationalPrices} from './international-prices.mjs';

const validNumber = (value,min,max) => Number.isFinite(value) && value >= min && value <= max;
const point = value => validNumber(value?.lat,-90,90) && validNumber(value.lon,-180,180);

export async function internationalTripReceipt(params, comparison, load = fetch) {
  const {country, origin, destination, fuel, liters, consumption} = params || {};
  const fuels = Object.hasOwn(countryFuels,country) ? countryFuels[country] : {};
  const field = Object.hasOwn(fuels,fuel) ? fuels[fuel] : null;
  const {direct, stations} = comparison || {};
  const validRoute = route => validNumber(route?.km,0,3000) && validNumber(route.minutes,0,2880);
  if (!field || !point(origin) || !point(destination) || !validNumber(liters,0,500) ||
      !validNumber(consumption,0.1,100) || !validRoute(direct) || !Array.isArray(stations) ||
      stations.length < 2 || stations.length > 4 || new Set(stations.map(s => s?.id)).size !== stations.length ||
      stations.some(s => !point(s) || typeof s.id !== 'string' || !s.id || s.id.length > 120 || !validRoute(s))) {
    throw new LedgerError('advanced_input_invalid');
  }
  const verified = (await Promise.all(stations.map(async station => {
    const {results} = await internationalPrices(country,station,1,load);
    const official = results.find(row => String(row.id) === station.id);
    const price = Number(official?.[field]);
    if (!validNumber(price,0.01,10) || !point(official?.geom)) return null;
    return {id:station.id, lat:official.geom.lat, lon:official.geom.lon, price, km:station.km, minutes:station.minutes,
      total:price * (liters + station.km * consumption / 100),
      address:String(official.adresse || '').slice(0,180),city:String(official.ville || '').slice(0,100)};
  }))).filter(Boolean);
  if (verified.length < 2) throw new LedgerError('advanced_no_data',422);
  verified.sort((a,b) => a.total - b.total);
  return {direct, verified:verified.length, choices:verified.map(station => ({station}))};
}
