import {countryFuels, internationalPrices} from './international-prices.mjs';
import {nearby} from './advanced.mjs';
import {LedgerError} from './features.mjs';

const fuels = {Gazole: 'gazole_prix', SP95: 'sp95_prix', SP98: 'sp98_prix',
  E10: 'e10_prix', E85: 'e85_prix', GPLc: 'gplc_prix'};
const franceClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Paris', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function radarParameters(params) {
  const {lat, lon, radius, fuel, country = 'france'} = params || {};
  const fields = country === 'france' ? fuels : Object.hasOwn(countryFuels, country) ? countryFuels[country] : {};
  if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lon) || Math.abs(lon) > 180 ||
      ![5, 10, 20, 50].includes(radius) || !Object.hasOwn(fields, fuel)) {
    throw new LedgerError('radar_input_invalid');
  }
  return {lat, lon, radius, fuel, country};
}

function timeMinutes(value) {
  const match = /^(\d{1,2})[.:](\d{2})$/.exec(String(value ?? ''));
  return match ? Number(match[1]) * 60 + Number(match[2]) : NaN;
}

function stationOpen(hours, day, minute) {
  if (!hours) return true;
  try {
    const schedule = typeof hours === 'string' ? JSON.parse(hours) : hours;
    if (schedule['@automate-24-24'] === '1') return true;
    const days = Array.isArray(schedule.jour) ? schedule.jour : [schedule.jour];
    const today = days.find(item => Number(item?.['@id']) === day);
    if (!today) return true;
    if (today['@ferme'] === '1') return false;
    if (!today.horaire) return true;
    const slots = Array.isArray(today.horaire) ? today.horaire : [today.horaire];
    return slots.some(slot => {
      const opens = timeMinutes(slot['@ouverture']);
      const closes = timeMinutes(slot['@fermeture']);
      return closes < opens ? minute >= opens || minute <= closes : minute >= opens && minute <= closes;
    });
  } catch { return true; }
}

export async function searchRadar(params, clock) {
  const {lat, lon, radius, fuel, country} = params;
  if (country !== 'france') {
    const data = await internationalPrices(country, {lat, lon}, radius);
    const field = countryFuels[country][fuel];
    return {results:data.results, observedAt:data.observedAt, completedAt:clock(),
      usable:data.results.some(row => Number(row[field]) > 0 && Number(row[field]) < 20 &&
        Number.isFinite(row.geom?.lat) && Number.isFinite(row.geom?.lon))};
  }
  const stations = await nearby({lat, lon}, radius);
  const completedAt = clock();
  const time = Object.fromEntries(franceClock.formatToParts(completedAt).map(part => [part.type, part.value]));
  const day = weekdays.indexOf(time.weekday) + 1;
  const minute = Number(time.hour) * 60 + Number(time.minute);
  const priceField = fuels[fuel];
  const results = stations.flatMap(row => {
    if (!row || !/^\d{1,20}$/.test(String(row.id))) return [];
    const lat = row.geom?.lat ?? Number(row.latitude) / 100000;
    const lon = row.geom?.lon ?? Number(row.longitude) / 100000;
    if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lon) || Math.abs(lon) > 180 ||
        (row.horaires_automate_24_24 !== 'Oui' && !stationOpen(row.horaires, day, minute))) return [];
    const price = Number(row[priceField]);
    return [{id: String(row.id), adresse: row.adresse, ville: row.ville, cp: row.cp, geom: {lat, lon},
      horaires_automate_24_24: row.horaires_automate_24_24,
      [priceField]: price > 0 && price < 20 ? price : null}];
  });
  return {results, completedAt, usable: results.some(row => row[priceField] !== null)};
}
