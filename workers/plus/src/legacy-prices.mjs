import {italyReadSnapshot} from './italy-import.mjs';
// Routes de prix du bundle historique fourni le 1er décembre 2026. Seules les fonctions Espagne/Italie sont reprises; aucun compte, secret, push ou admin.
// ==================== ESPAGNE ====================
// Source officielle : Ministerio para la Transicion Ecologica (Espagne)
// Recherche multi-provinces dynamique selon le rayon demande, avec cache,
// tolerance de panne partielle et deduplication. Voir commentaires ci-dessous.
var MARGE_SECURITE_KM_ES = 90;
var MAX_PROVINCES_ES = 6;
var CACHE_TTL_SECONDES_ES = 1800;
var TIMEOUT_MS_ES = 8000;
var PROVINCES_ES = [
  { code: "01", nom: "\xC1lava", lat: 42.8467, lon: -2.6716 },
  { code: "02", nom: "Albacete", lat: 38.9943, lon: -1.8585 },
  { code: "03", nom: "Alicante", lat: 38.3452, lon: -0.481 },
  { code: "04", nom: "Almer\xEDa", lat: 36.8381, lon: -2.4597 },
  { code: "05", nom: "\xC1vila", lat: 40.6566, lon: -4.6812 },
  { code: "06", nom: "Badajoz", lat: 38.8794, lon: -6.9707 },
  { code: "07", nom: "Baleares", lat: 39.5696, lon: 2.6502 },
  { code: "08", nom: "Barcelona", lat: 41.3851, lon: 2.1734 },
  { code: "09", nom: "Burgos", lat: 42.3439, lon: -3.6969 },
  { code: "10", nom: "C\xE1ceres", lat: 39.4753, lon: -6.3724 },
  { code: "11", nom: "C\xE1diz", lat: 36.5271, lon: -6.2886 },
  { code: "12", nom: "Castell\xF3n", lat: 39.9864, lon: -0.0513 },
  { code: "13", nom: "Ciudad Real", lat: 38.9848, lon: -3.9272 },
  { code: "14", nom: "C\xF3rdoba", lat: 37.8882, lon: -4.7794 },
  { code: "15", nom: "A Coru\xF1a", lat: 43.3623, lon: -8.4115 },
  { code: "16", nom: "Cuenca", lat: 40.0704, lon: -2.1374 },
  { code: "17", nom: "Girona", lat: 41.9794, lon: 2.8214 },
  { code: "18", nom: "Granada", lat: 37.1773, lon: -3.5986 },
  { code: "19", nom: "Guadalajara", lat: 40.6333, lon: -3.1669 },
  { code: "20", nom: "Guip\xFAzcoa", lat: 43.3183, lon: -1.9812 },
  { code: "21", nom: "Huelva", lat: 37.2614, lon: -6.9447 },
  { code: "22", nom: "Huesca", lat: 42.1401, lon: -0.4089 },
  { code: "23", nom: "Ja\xE9n", lat: 37.7796, lon: -3.7849 },
  { code: "24", nom: "Le\xF3n", lat: 42.5987, lon: -5.5671 },
  { code: "25", nom: "Lleida", lat: 41.6176, lon: 0.62 },
  { code: "26", nom: "La Rioja", lat: 42.4627, lon: -2.4449 },
  { code: "27", nom: "Lugo", lat: 43.0121, lon: -7.556 },
  { code: "28", nom: "Madrid", lat: 40.4168, lon: -3.7038 },
  { code: "29", nom: "M\xE1laga", lat: 36.7213, lon: -4.4213 },
  { code: "30", nom: "Murcia", lat: 37.9922, lon: -1.1307 },
  { code: "31", nom: "Navarra", lat: 42.8125, lon: -1.6458 },
  { code: "32", nom: "Ourense", lat: 42.3358, lon: -7.8639 },
  { code: "33", nom: "Asturias", lat: 43.3603, lon: -5.8448 },
  { code: "34", nom: "Palencia", lat: 42.0096, lon: -4.5288 },
  { code: "35", nom: "Las Palmas", lat: 28.1235, lon: -15.4363 },
  { code: "36", nom: "Pontevedra", lat: 42.431, lon: -8.6444 },
  { code: "37", nom: "Salamanca", lat: 40.9701, lon: -5.6635 },
  { code: "38", nom: "Santa Cruz de Tenerife", lat: 28.4636, lon: -16.2518 },
  { code: "39", nom: "Cantabria", lat: 43.4623, lon: -3.8099 },
  { code: "40", nom: "Segovia", lat: 40.9429, lon: -4.1088 },
  { code: "41", nom: "Sevilla", lat: 37.3891, lon: -5.9845 },
  { code: "42", nom: "Soria", lat: 41.7636, lon: -2.4649 },
  { code: "43", nom: "Tarragona", lat: 41.1189, lon: 1.2445 },
  { code: "44", nom: "Teruel", lat: 40.3456, lon: -1.1065 },
  { code: "45", nom: "Toledo", lat: 39.8628, lon: -4.0273 },
  { code: "46", nom: "Valencia", lat: 39.4699, lon: -0.3763 },
  { code: "47", nom: "Valladolid", lat: 41.6523, lon: -4.7245 },
  { code: "48", nom: "Vizcaya", lat: 43.263, lon: -2.935 },
  { code: "49", nom: "Zamora", lat: 41.5033, lon: -5.7446 },
  { code: "50", nom: "Zaragoza", lat: 41.6488, lon: -0.8891 },
  { code: "51", nom: "Ceuta", lat: 35.8894, lon: -5.3213 },
  { code: "52", nom: "Melilla", lat: 35.2923, lon: -2.9381 }
];
function haversineEs(a, b, c, d) {
  var R = 6371, dL = (c - a) * Math.PI / 180, dO = (d - b) * Math.PI / 180;
  var x = Math.sin(dL / 2) * Math.sin(dL / 2) + Math.cos(a * Math.PI / 180) * Math.cos(c * Math.PI / 180) * Math.sin(dO / 2) * Math.sin(dO / 2);
  return R * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}
function parseNombreEs(s) {
  if (s === null || s === void 0 || s === "") return null;
  var n = parseFloat(String(s).replace(",", "."));
  return isNaN(n) ? null : n;
}
function selectionnerProvincesEs(lat, lon, rayonKm) {
  var seuil = rayonKm + MARGE_SECURITE_KM_ES;
  return PROVINCES_ES.map(function(p) {
    return { p, d: haversineEs(lat, lon, p.lat, p.lon) };
  }).filter(function(x) {
    return x.d <= seuil;
  }).sort(function(a, b) {
    return a.d - b.d;
  }).slice(0, MAX_PROVINCES_ES).map(function(x) {
    return x.p;
  });
}
async function fetchProvinceEs(codeProvince, ctx) {
  var cacheEdge = caches.default;
  var cacheKey = new Request("https://cache.internal/es-provincia-" + codeProvince);
  var cached = await cacheEdge.match(cacheKey);
  if (cached) return cached.json();
  var controller = new AbortController();
  var timeoutId = setTimeout(function() {
    controller.abort();
  }, TIMEOUT_MS_ES);
  try {
    var url2 = "https://sedeaplicaciones.minetur.gob.es/ServiciosRESTCarburantes/PreciosCarburantes/EstacionesTerrestres/FiltroProvincia/" + codeProvince;
    var resp = await fetch(url2, { headers: { "Accept": "application/json" }, signal: controller.signal, redirect: "manual" });
    clearTimeout(timeoutId);
    if (!resp.ok) return null;
    var data = await resp.json();
    var toCache = new Response(JSON.stringify(data), { headers: { "Content-Type": "application/json", "Cache-Control": "max-age=" + CACHE_TTL_SECONDES_ES } });
    if (ctx && ctx.waitUntil) ctx.waitUntil(cacheEdge.put(cacheKey, toCache));
    return data;
  } catch (e) {
    clearTimeout(timeoutId);
    return null;
  }
}
function normaliserStationEs(raw, lat, lon) {
  var stLat = parseNombreEs(raw["Latitud"]);
  var stLon = parseNombreEs(raw["Longitud (WGS84)"]);
  if (stLat === null || stLon === null) return null;
  return {
    id: raw["IDEESS"] || raw["R\xF3tulo"] + "-" + raw["C.P."],
    adresse: raw["Direcci\xF3n"] || "",
    ville: raw["Localidad"] || raw["Municipio"] || "",
    cp: raw["C.P."] || "",
    geom: { lat: stLat, lon: stLon },
    horaires: raw["Horario"] || null,
    horaires_automate_24_24: "Non",
    gasoleoA_prix: parseNombreEs(raw["Precio Gasoleo A"]),
    gasoleoPremium_prix: parseNombreEs(raw["Precio Gasoleo Premium"]),
    gasolina95_prix: parseNombreEs(raw["Precio Gasolina 95 E5"]),
    gasolina98_prix: parseNombreEs(raw["Precio Gasolina 98 E5"]),
    glp_prix: parseNombreEs(raw["Precio Gases licuados del petr\xF3leo"]),
    distance: haversineEs(lat, lon, stLat, stLon)
  };
}
const ES_SNAPSHOT_URL = "https://carburantradar.fr/donnees/espagne-precios.json.gz";
const ES_SNAPSHOT_MAX_AGE = 3 * 86400000;
let esSnapshot;

async function getSpainSnapshot() {
  const now = Date.now();
  if (esSnapshot && now < esSnapshot.refresh && now - esSnapshot.observed < ES_SNAPSHOT_MAX_AGE) return esSnapshot;
  try {
    const response = await fetch(ES_SNAPSHOT_URL, {
      signal: AbortSignal.timeout(6000),
      cf: {cacheEverything: true, cacheTtlByStatus: {"200-299": 300, "400-599": 0}},
    });
    if (!response.ok) return null;
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length > 12 * 1024 * 1024) return null;
    const decoded = bytes[0] === 31 && bytes[1] === 139
      ? new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")))
      : new Response(bytes);
    const data = await decoded.json();
    const observed = Date.parse(data.observedAt);
    const rows = data.ListaEESSPrecio;
    if (!Number.isFinite(observed) || observed > now + 3600000 || now - observed >= ES_SNAPSHOT_MAX_AGE ||
        !Array.isArray(rows) || rows.length < 3000 || rows.length > 16000) return null;
    esSnapshot = {refresh: now + 300000, observed, rows};
    return esSnapshot;
  } catch {
    return null;
  }
}
async function handleEspagne(request, ctx, headers) {
  var url2 = new URL(request.url);
  var lat = parseFloat(url2.searchParams.get("lat"));
  var lon = parseFloat(url2.searchParams.get("lon"));
  var dist = parseFloat(url2.searchParams.get("dist")) || 10;
  var limit = parseInt(url2.searchParams.get("limit")) || 100;
  if (isNaN(lat) || isNaN(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    return new Response(JSON.stringify({ error: "Coordonn\xE9es invalides" }), { status: 400, headers });
  }
  var provinces = selectionnerProvincesEs(lat, lon, dist);
  var reponses = await Promise.allSettled(provinces.map(function(p) {
    return fetchProvinceEs(p.code, ctx);
  }));
  var stationsParId = /* @__PURE__ */ new Map();
  const disponible = reponses.filter(r => r.status === "fulfilled" && Array.isArray(r.value?.ListaEESSPrecio));
  const snapshot = disponible.length < provinces.length ? await getSpainSnapshot() : null;
  if (provinces.length && !snapshot && disponible.length === 0) {
    return new Response(JSON.stringify({error: "spain_prices_unavailable"}), {status: 503, headers});
  }
  const sources = snapshot ? [snapshot.rows] : disponible.map(r => r.value.ListaEESSPrecio);
  for (const rows of sources) {
    for (const raw of rows) {
      if (String(raw["Tipo Venta"] || "").trim().toUpperCase() === "R") continue;
      const st = normaliserStationEs(raw, lat, lon);
      if (st && st.distance <= dist) stationsParId.set(st.id, st);
    }
  }
  var resultats = Array.from(stationsParId.values()).sort(function(a, b) {
    return a.distance - b.distance;
  }).slice(0, limit);
  return new Response(JSON.stringify({results: resultats, ...(snapshot && {
    source: "official_snapshot", observedAt: new Date(snapshot.observed).toISOString(),
  }), ...(!snapshot && disponible.length < provinces.length && {partial: true})}), {headers});
}
// ==================== FIN ESPAGNE ====================

// ==================== ITALIE ====================
// Source officielle : MIMIT (Ministero delle Imprese e del Made in Italy)
// Contrairement a l'Espagne, deux fichiers CSV nationaux complets (annuaire +
// prix), sans filtre par zone a la source. Ici on ne les telecharge plus a
// chaque requete : une base D1 (env.DB_ITALIE) garde les stations a jour,
// rafraichie automatiquement en arriere-plan une fois par jour. Chaque
// recherche utilisateur ne fait qu'une requete SQL indexee (rapide), jamais
// de telechargement de CSV dans le chemin critique (sauf tout premier import).
var URL_ANAGRAFICA_IT = "https://www.mimit.gov.it/images/exportCSV/anagrafica_impianti_attivi.csv";
var URL_PREZZI_IT = "https://www.mimit.gov.it/images/exportCSV/prezzo_alle_8.csv";
var DUREE_FRAICHEUR_MS_IT = 20 * 3600 * 1000; // 20h : au-dela, on relance un import
var TIMEOUT_MS_IT = 25000;
var TAILLE_LOT_IT = 400; // nb de lignes par batch D1
var CARBURANTS_IT = {
  "benzina": "benzina_prix",
  "gasolio": "gasolio_prix",
  "gpl": "gpl_prix",
  "metano": "metano_prix"
};

function haversineIt(a, b, c, d) {
  var R = 6371, dL = (c - a) * Math.PI / 180, dO = (d - b) * Math.PI / 180;
  var x = Math.sin(dL / 2) * Math.sin(dL / 2) + Math.cos(a * Math.PI / 180) * Math.cos(c * Math.PI / 180) * Math.sin(dO / 2) * Math.sin(dO / 2);
  return R * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

// Parse un CSV pipe-delimite en ignorant les lignes d'en-tete (date
// d'extraction + noms de colonnes) : on ne garde que les lignes dont le
// premier champ est un identifiant numerique (donnee reelle).
function parserCsvPipeIt(texte) {
  var lignes = texte.split("\n");
  var resultat = [];
  for (var i = 0; i < lignes.length; i++) {
    var ligne = lignes[i].replace(/\r$/, "");
    if (!ligne) continue;
    var champs = ligne.split("|");
    if (champs.length < 5) continue;
    if (!/^\d+$/.test(champs[0].trim())) continue;
    resultat.push(champs);
  }
  return resultat;
}

async function assurerSchemaItalie(db) {
  await db.exec("CREATE TABLE IF NOT EXISTS stations_it (id TEXT PRIMARY KEY, gestore TEXT, bandiera TEXT, adresse TEXT, ville TEXT, provincia TEXT, lat REAL, lon REAL, benzina_prix REAL, gasolio_prix REAL, gpl_prix REAL, metano_prix REAL, maj INTEGER)");
  await db.exec("CREATE INDEX IF NOT EXISTS idx_stations_it_lat ON stations_it(lat)");
  await db.exec("CREATE INDEX IF NOT EXISTS idx_stations_it_lon ON stations_it(lon)");
}

// Telecharge + parse les 2 CSV nationaux et met a jour la base D1.
// Upsert ligne par ligne (par lots) puis suppression des stations disparues
// du nouveau fichier : jamais de fenetre ou la table est vide pour un
// utilisateur qui chercherait pile pendant le rafraichissement.
async function importerDatasetItalie(env) {
  var db = env.DB_ITALIE;
  if (!db) return false;
  await assurerSchemaItalie(db);

  var controller = new AbortController();
  var timeoutId = setTimeout(function() {
    controller.abort();
  }, TIMEOUT_MS_IT);
  try {
    var reponses = await Promise.all([
      fetch(URL_ANAGRAFICA_IT, { signal: controller.signal }),
      fetch(URL_PREZZI_IT, { signal: controller.signal })
    ]);
    clearTimeout(timeoutId);
    if (!reponses[0].ok || !reponses[1].ok) return false;
    var texteAnagrafica = await reponses[0].text();
    var textePrezzi = await reponses[1].text();

    var lignesAnagrafica = parserCsvPipeIt(texteAnagrafica);
    var stationsParId = /* @__PURE__ */ new Map();
    lignesAnagrafica.forEach(function(c) {
      var lat = parseFloat(c[8]);
      var lon = parseFloat(c[9]);
      if (isNaN(lat) || isNaN(lon)) return;
      stationsParId.set(c[0].trim(), {
        id: c[0].trim(),
        gestore: (c[1] || "").trim(),
        bandiera: (c[2] || "").trim(),
        adresse: (c[5] || "").trim(),
        ville: (c[6] || "").trim(),
        provincia: (c[7] || "").trim(),
        lat, lon,
        benzina_prix: null, gasolio_prix: null, gpl_prix: null, metano_prix: null
      });
    });

    var lignesPrezzi = parserCsvPipeIt(textePrezzi);
    var prixVus = /* @__PURE__ */ new Map();
    lignesPrezzi.forEach(function(c) {
      var idStation = c[0].trim();
      var station = stationsParId.get(idStation);
      if (!station) return;
      var nomCarburant = (c[1] || "").trim().toLowerCase();
      var champ = CARBURANTS_IT[nomCarburant];
      if (!champ) return;
      var prix = parseFloat(c[2]);
      if (isNaN(prix) || prix <= 0) return;
      var isSelf = c[3] === "1";
      var cleVue = idStation + "|" + champ;
      var dejaSelf = prixVus.get(cleVue);
      if (dejaSelf && !isSelf) return;
      prixVus.set(cleVue, isSelf);
      station[champ] = prix;
    });

    var maintenant = Date.now();
    var toutesStations = Array.from(stationsParId.values());
    var requetePreparee = db.prepare(
      "INSERT INTO stations_it (id,gestore,bandiera,adresse,ville,provincia,lat,lon,benzina_prix,gasolio_prix,gpl_prix,metano_prix,maj) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13) ON CONFLICT(id) DO UPDATE SET gestore=?2,bandiera=?3,adresse=?4,ville=?5,provincia=?6,lat=?7,lon=?8,benzina_prix=?9,gasolio_prix=?10,gpl_prix=?11,metano_prix=?12,maj=?13"
    );

    for (var i = 0; i < toutesStations.length; i += TAILLE_LOT_IT) {
      var lot = toutesStations.slice(i, i + TAILLE_LOT_IT);
      var statements = lot.map(function(s) {
        return requetePreparee.bind(s.id, s.gestore, s.bandiera, s.adresse, s.ville, s.provincia, s.lat, s.lon, s.benzina_prix, s.gasolio_prix, s.gpl_prix, s.metano_prix, maintenant);
      });
      await db.batch(statements);
    }

    await db.prepare("DELETE FROM stations_it WHERE maj < ?1").bind(maintenant).run();

    return true;
  } catch (e) {
    clearTimeout(timeoutId);
    return false;
  }
}

async function handleItalie(request, env, ctx, headers) {
  var url2 = new URL(request.url);
  var lat = parseFloat(url2.searchParams.get("lat"));
  var lon = parseFloat(url2.searchParams.get("lon"));
  var dist = parseFloat(url2.searchParams.get("dist")) || 10;
  var limit = parseInt(url2.searchParams.get("limit")) || 100;
  if (isNaN(lat) || isNaN(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    return new Response(JSON.stringify({ error: "Coordinate non valide" }), { status: 400, headers });
  }

  var db = env.DB_ITALIE;
  if (!db) {
    return new Response(JSON.stringify({ results: [], erreur: "base_de_donnees_non_configuree" }), { headers });
  }
  // The public route is strictly read-only. Provision and refresh this
  // dataset through a separately approved, bounded administrative job.

  var latDelta = dist / 111;
  var lonDelta = dist / (111 * Math.cos(lat * Math.PI / 180) || 1);
  var lignes = env.ITALY_ATOMIC_IMPORT === '1'
    ? await italyReadSnapshot(db, {lat, lon, dist})
    : await db.prepare(
      "SELECT id,gestore,bandiera,adresse,ville,provincia,lat,lon,benzina_prix,gasolio_prix,gpl_prix,metano_prix FROM stations_it WHERE lat BETWEEN ?1 AND ?2 AND lon BETWEEN ?3 AND ?4"
    ).bind(lat - latDelta, lat + latDelta, lon - lonDelta, lon + lonDelta).all();

  var resultats = (lignes.results || []).map(function(s) {
    return {
      id: s.id, adresse: s.adresse, ville: s.ville, cp: "",
      geom: { lat: s.lat, lon: s.lon },
      horaires: null, horaires_automate_24_24: "Non",
      benzina_prix: s.benzina_prix, gasolio_prix: s.gasolio_prix, gpl_prix: s.gpl_prix, metano_prix: s.metano_prix,
      distance: haversineIt(lat, lon, s.lat, s.lon)
    };
  }).filter(function(s) {
    return s.distance <= dist;
  }).sort(function(a, b) {
    return a.distance - b.distance;
  }).slice(0, limit);

  return new Response(JSON.stringify({ results: resultats, ...(lignes.snapshotDate && {snapshotDate: lignes.snapshotDate}) }), { headers });
}
// ==================== FIN ITALIE ====================
export {handleEspagne, handleItalie};
