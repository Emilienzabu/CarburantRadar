const countries = new Set(['france', 'espagne', 'italie']);
const fuelCountry = new Map([
  ...['Gazole','SP95','SP98','E10','E85','GPLc'].map(fuel => [fuel, 'france']),
  ...['GasoleoA','GasoleoPremium','Gasolina95','Gasolina98','GLP'].map(fuel => [fuel, 'espagne']),
  ...['benzina','gasolio','gpl','metano'].map(fuel => [fuel, 'italie']),
]);
const blank = () => ({favs: {}, names: {}, reps: [], prefs: {}});
const object = value => value && typeof value === 'object' && !Array.isArray(value);
export const countryValid = value => countries.has(value);
export function historicalCountry(profile) {
  return countryValid(profile?.country) ? profile.country : fuelCountry.get(profile?.prefs?.fu ?? profile?.prefs?.fuel) || null;
}
function rootProfile(profile) {
  const {countries: _countries, historicalAdopted: _adopted, vehiclePool: _vehiclePool, ...root} = profile;
  return root;
}

function vehiclesFrom(prefs) {
  return Array.isArray(prefs?.vehicles) ? prefs.vehicles.filter(vehicle => object(vehicle) &&
    typeof vehicle.id === 'string' && vehicle.id.length <= 120 && vehicle.id &&
    typeof vehicle.nom === 'string' && vehicle.nom.length <= 120 && vehicle.nom.trim() &&
    Number.isFinite(vehicle.reservoir) && vehicle.reservoir >= 5 && vehicle.reservoir <= 300 &&
    Number.isFinite(vehicle.conso) && vehicle.conso >= 1 && vehicle.conso <= 40) : [];
}

function sharedVehicles(profile) {
  if (object(profile.vehiclePool)) return profile.vehiclePool;
  const lists = [...countries].map(country => profile.countries?.[country]?.prefs);
  lists.push(profile.prefs, profile);
  const vehicles = new Map();
  for (const prefs of lists) {
    for (const vehicle of vehiclesFrom(prefs)) if (!vehicles.has(vehicle.id)) vehicles.set(vehicle.id,vehicle);
  }
  const vehicleDefault = lists.map(prefs => prefs?.vehicleDefault).find(id => vehicles.has(id));
  return {vehicles:[...vehicles.values()], vehicleDefault:vehicleDefault || vehicles.keys().next().value || null};
}

function localProfile(profile, country) {
  if (object(profile.countries?.[country])) return profile.countries[country];
  if (!profile.historicalAdopted && historicalCountry(profile) === country) return rootProfile(profile);
  return blank();
}

export function countryProfile(profile, country) {
  if (!countryValid(country)) return profile;
  const local = localProfile(profile,country);
  const shared = sharedVehicles(profile);
  return shared.vehicles.length || profile.vehiclePool ? {...local, prefs:{...local.prefs,...shared}} : local;
}
export function historicalPending(profile) {
  return !profile.historicalAdopted && !historicalCountry(profile) &&
    (Object.keys(profile.favs || {}).length > 0 || Object.keys(profile.names || {}).length > 0 ||
      profile.reps?.length > 0 || Object.keys(profile.prefs || {}).length > 0 || profile.vehicles?.length > 0);
}
export function countryNeedsDecision(profile,country) {
  return countryValid(country) && !!historicalPending(profile) && !object(profile.countries?.[country]);
}
export function mergeCountryProfile(profile, country, data) {
  if (!countryValid(country) || !object(data)) throw new Error('Invalid country profile');
  const safe = Object.fromEntries(Object.entries(data).filter(([key]) => !['countries', 'historicalAdopted', 'vehiclePool', 'country', '__proto__', 'constructor', 'prototype'].includes(key)));
  const previous = localProfile(profile, country);
  const prefs = object(safe.prefs) ? Object.fromEntries(Object.entries(safe.prefs).filter(([key]) =>
    !['__proto__','constructor','prototype','vehicles','vehicleDefault','vehicleEdit'].includes(key))) : null;
  const merged = {...previous,...safe,...(prefs && {prefs:{...(object(previous.prefs)?previous.prefs:{}),...prefs}})};
  const vehiclePool = {...sharedVehicles(profile)};
  if (object(safe.prefs?.vehicleEdit)) {
    const {upsert, remove, defaultId} = safe.prefs.vehicleEdit;
    const pool = new Map(vehiclePool.vehicles.map(vehicle => [vehicle.id,vehicle]));
    if (Array.isArray(remove)) for (const id of remove) pool.delete(id);
    for (const vehicle of vehiclesFrom({vehicles:upsert})) pool.set(vehicle.id,vehicle);
    vehiclePool.vehicles = [...pool.values()];
    vehiclePool.vehicleDefault = pool.has(defaultId) ? defaultId :
      pool.has(vehiclePool.vehicleDefault) ? vehiclePool.vehicleDefault : pool.keys().next().value || null;
  }
  return {...profile, ...((profile.vehiclePool || vehiclePool.vehicles.length || safe.prefs?.vehicleEdit) && {vehiclePool}), countries: {...(object(profile.countries) ? profile.countries : {}), [country]: merged}};
}
export function adoptHistoricalProfile(profile, country) {
  if (!countryValid(country) || !historicalPending(profile) || object(profile.countries?.[country])) return null;
  return {...mergeCountryProfile(profile, country, rootProfile(profile)), historicalAdopted: country};
}
export function initializeBlankCountry(profile,country) {
  return countryNeedsDecision(profile,country) ? mergeCountryProfile(profile,country,blank()) : null;
}
