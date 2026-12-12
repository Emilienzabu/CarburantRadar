const encoder = new TextEncoder();
const hex = bytes => Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');

async function keyFor(secret) {
  if (typeof secret !== 'string' || secret.length < 32) throw new Error('Guest service unavailable');
  return crypto.subtle.importKey('raw', encoder.encode(secret), {name: 'HMAC', hash: 'SHA-256'}, false, ['sign', 'verify']);
}

const payload = (id, created) => encoder.encode('carburantradar:guest:v1:' + id + ':' + created);

export async function issueGuest(secret, now = Date.now()) {
  const id = hex(crypto.getRandomValues(new Uint8Array(32)));
  const signature = hex(await crypto.subtle.sign('HMAC', await keyFor(secret), payload(id, now)));
  return 'guest.' + id + '.' + now + '.' + signature;
}

export async function verifyGuest(header, secret) {
  const match = header?.match(/^Bearer guest\.([a-f0-9]{64})\.(\d{13})\.([a-f0-9]{64})$/);
  if (!match) return null;
  const [, id, created, signature] = match;
  const bytes = Uint8Array.from(signature.match(/../g), pair => parseInt(pair, 16));
  if (!await crypto.subtle.verify('HMAC', await keyFor(secret), bytes, payload(id, created))) return null;
  return {guest: 'guest:' + id, created: Number(created)};
}
