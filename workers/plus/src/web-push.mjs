import {alertSubscription} from './features.mjs';

// Web Push sender from carburant-proxy, using deployment-specific VAPID keys.
function base64UrlToUint8Array(base64url) {
  const padding = "=".repeat((4 - base64url.length % 4) % 4);
  const base64 = (base64url + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const arr = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
  return arr;
}
function uint8ArrayToBase64Url(bytes) {
  let str = "";
  for (let i = 0; i < bytes.length; i++) str += String.fromCharCode(bytes[i]);
  return btoa(str).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function concatUint8Arrays(arrays) {
  const total = arrays.reduce((n, a) => n + a.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}
function texteVersUint8Array(str) {
  return new TextEncoder().encode(str);
}
async function hmacSha256(cleBrute, donnees) {
  const cle = await crypto.subtle.importKey("raw", cleBrute, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", cle, donnees));
}
async function hkdfExpand(prk, info, longueur) {
  const bloc = await hmacSha256(prk, concatUint8Arrays([info, new Uint8Array([1])]));
  return bloc.slice(0, longueur);
}
async function creerJetonVapid(audience, privateKeyB64Url, clePublique) {
  const header = { typ: "JWT", alg: "ES256" };
  const maintenant = Math.floor(Date.now() / 1e3);
  const payload = { aud: audience, exp: maintenant + 12 * 3600, sub: "mailto:contact@carburantradar.fr" };
  const headerB64 = uint8ArrayToBase64Url(texteVersUint8Array(JSON.stringify(header)));
  const payloadB64 = uint8ArrayToBase64Url(texteVersUint8Array(JSON.stringify(payload)));
  const nonSigne = headerB64 + "." + payloadB64;
  const jwk = { kty: "EC", crv: "P-256", x: uint8ArrayToBase64Url(clePublique.slice(1, 33)),
    y: uint8ArrayToBase64Url(clePublique.slice(33)), d: privateKeyB64Url, ext: true };
  const clePrivee = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, clePrivee, texteVersUint8Array(nonSigne));
  return nonSigne + "." + uint8ArrayToBase64Url(new Uint8Array(signature));
}
async function chiffrerPourAbonne(texteMessage, p256dhB64Url, authB64Url) {
  const clePubliqueAbonne = base64UrlToUint8Array(p256dhB64Url);
  const authSecret = base64UrlToUint8Array(authB64Url);
  const messageBytes = texteVersUint8Array(texteMessage);
  const paireEphemere = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const clePubliqueServeur = new Uint8Array(await crypto.subtle.exportKey("raw", paireEphemere.publicKey));
  const cleAbonneImportee = await crypto.subtle.importKey("raw", clePubliqueAbonne, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const secretEcdh = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: cleAbonneImportee }, paireEphemere.privateKey, 256));
  const sel = crypto.getRandomValues(new Uint8Array(16));
  const infoCle = concatUint8Arrays([texteVersUint8Array("WebPush: info\0"), clePubliqueAbonne, clePubliqueServeur]);
  const prkCle = await hmacSha256(authSecret, secretEcdh);
  const ikm = await hkdfExpand(prkCle, infoCle, 32);
  const prk = await hmacSha256(sel, ikm);
  const cek = await hkdfExpand(prk, texteVersUint8Array("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdfExpand(prk, texteVersUint8Array("Content-Encoding: nonce\0"), 12);
  const cleCek = await crypto.subtle.importKey("raw", cek, { name: "AES-GCM" }, false, ["encrypt"]);
  const donneesAChiffrer = concatUint8Arrays([messageBytes, new Uint8Array([2])]);
  const chiffre = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, cleCek, donneesAChiffrer));
  const tailleEnreg = new Uint8Array(4);
  new DataView(tailleEnreg.buffer).setUint32(0, 4096, false);
  const entete = concatUint8Arrays([sel, tailleEnreg, new Uint8Array([clePubliqueServeur.length]), clePubliqueServeur]);
  return concatUint8Arrays([entete, chiffre]);
}
// "extra" : champs ajoutes au message (stationId, lat, lon) pour que le clic sur la notification ouvre l'app sur la bonne station
export async function sendNotification(subscription, title, body, env, extra) {
  if (!env.VAPID_PRIVATE_KEY || !env.VAPID_PUBLIC_KEY) return { ok: false, expire: false };
  try {
    const sub = alertSubscription(subscription);
    const clePublique = base64UrlToUint8Array(env.VAPID_PUBLIC_KEY);
    if (clePublique.length !== 65 || clePublique[0] !== 4) return { ok: false, expire: false };
    const audience = new URL(sub.endpoint).origin;
    const jeton = await creerJetonVapid(audience, env.VAPID_PRIVATE_KEY, clePublique);
    const corpsChiffre = await chiffrerPourAbonne(JSON.stringify(Object.assign({ title, body }, extra || {})), sub.keys.p256dh, sub.keys.auth);
    const reponse = await fetch(sub.endpoint, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Encoding": "aes128gcm",
        "TTL": "21600",
        "Authorization": "vapid t=" + jeton + ", k=" + env.VAPID_PUBLIC_KEY
      },
      body: corpsChiffre
    });
    if (reponse.ok) return { ok: true };
    return { ok: false, expire: reponse.status === 404 || reponse.status === 410 };
  } catch {
    return { ok: false, expire: false };
  }
}
