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
  const {countries: _countries, historicalAdopted: _adopted, ...root} = profile;
  return root;
}
export function countryProfile(profile, country) {
  if (!countryValid(country)) return profile;
  if (object(profile.countries) && object(profile.countries[country])) return profile.countries[country];
  // Legacy records predate country namespaces. Keep the original untouched.
  if (!profile.historicalAdopted && historicalCountry(profile) === country) return rootProfile(profile);
  return blank();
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
  const safe = Object.fromEntries(Object.entries(data).filter(([key]) => !['countries', 'historicalAdopted', 'country', '__proto__', 'constructor', 'prototype'].includes(key)));
  const previous = countryProfile(profile, country);
  const prefs = object(safe.prefs) ? Object.fromEntries(Object.entries(safe.prefs).filter(([key]) =>
    !['__proto__','constructor','prototype'].includes(key))) : null;
  const merged = {...previous,...safe,...(prefs && {prefs:{...(object(previous.prefs)?previous.prefs:{}),...prefs}})};
  // Never copy client metadata into the shared root/archive, and never overwrite another country.
  return {...profile, countries: {...(object(profile.countries) ? profile.countries : {}), [country]: merged}};
}
export function adoptHistoricalProfile(profile, country) {
  if (!countryValid(country) || !historicalPending(profile) || object(profile.countries?.[country])) return null;
  return {...mergeCountryProfile(profile, country, rootProfile(profile)), historicalAdopted: country};
}
export function initializeBlankCountry(profile,country) {
  return countryNeedsDecision(profile,country) ? mergeCountryProfile(profile,country,blank()) : null;
}
