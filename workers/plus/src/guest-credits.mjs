const encoder = new TextEncoder();
const guestPattern = /^guest\.([a-f0-9]{64})\.([a-f0-9]{64})$/;
const hex = data => Array.from(new Uint8Array(data), byte => byte.toString(16).padStart(2, '0')).join('');

async function key(secret) {
  return crypto.subtle.importKey('raw', encoder.encode(secret), {name:'HMAC', hash:'SHA-256'}, false, ['sign','verify']);
}

function payload(id) {
  return encoder.encode('carburantradar:guest-credits:v1:' + id);
}

export async function issueGuestToken(secret) {
  const id = hex(crypto.getRandomValues(new Uint8Array(32)));
  const signature = hex(await crypto.subtle.sign('HMAC', await key(secret), payload(id)));
  return 'guest.' + id + '.' + signature;
}

export async function guestAccount(authorization, secret) {
  if (!secret || !authorization?.startsWith('Bearer guest.')) return null;
  const match = guestPattern.exec(authorization.slice(7));
  if (!match) return null;
  const [, id, signature] = match;
  const bytes = Uint8Array.from(signature.match(/../g), byte => Number.parseInt(byte, 16));
  return await crypto.subtle.verify('HMAC', await key(secret), bytes, payload(id)) ? 'guest:' + id : null;
}
