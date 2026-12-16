const root = 'https://carburantradar.fr/donnees/italie-historique/';
const calendar = new Intl.DateTimeFormat('sv-SE', {timeZone:'Europe/Rome', dateStyle:'short'});

async function readFile(name) {
  const response = await fetch(root + name + '.json.gz', {signal:AbortSignal.timeout(10000)});
  if (!response.ok || !response.body) throw new Error('Italian price history unavailable');
  const bytes = new Uint8Array(await response.arrayBuffer());
  const body = bytes[0] === 31 && bytes[1] === 139
    ? new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
    : bytes;
  return new Response(body).json();
}

export async function italianAlertPrices({lat, lon, rayon}, now = Date.now(), read = readFile) {
  const index = await read('index');
  const latDelta = rayon / 110;
  const lonDelta = rayon / (110 * Math.max(0.001, Math.cos(lat * Math.PI / 180)));
  const provinces = Object.entries(index).filter(([province, box]) =>
    /^[A-Z]{2}$/.test(province) && box[0] <= lat + latDelta && box[2] >= lat - latDelta &&
    box[1] <= lon + lonDelta && box[3] >= lon - lonDelta);
  const files = await Promise.all(provinces.map(([province]) => read(province)));
  const entries = files.flatMap(file => Object.entries(file));
  const recent = [calendar.format(now), calendar.format(now - 86400000)];
  const day = recent.find(date => entries.some(([, row]) => row[5][date]));
  if (!day) return [];
  const stations = new Map();
  for (const [id, [stationLat, stationLon, , adresse, ville, prices]] of entries) {
    if (!Array.isArray(prices[day])) continue;
    const rad = Math.PI / 180;
    const distance = 6371 * 2 * Math.asin(Math.sqrt(Math.sin((stationLat - lat) * rad / 2) ** 2 +
      Math.cos(lat * rad) * Math.cos(stationLat * rad) * Math.sin((stationLon - lon) * rad / 2) ** 2));
    if (distance > rayon) continue;
    const [diesel, gasoline, , , methane, lpg] = prices[day];
    stations.set(id, {id, adresse, ville, geom:{lat:stationLat,lon:stationLon},
      gasolio_prix:diesel / 1000, benzina_prix:gasoline / 1000, metano_prix:methane / 1000, gpl_prix:lpg / 1000});
  }
  return [...stations.values()];
}
