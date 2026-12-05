const encoder = new TextEncoder();
const decoder = new TextDecoder();
const context = encoder.encode('CarburantRadar KV backup v1');
const encode = value => btoa(Array.from(new Uint8Array(value), byte => String.fromCharCode(byte)).join(''));
const decode = value => Uint8Array.from(atob(value), character => character.charCodeAt(0));
const names = ['USERS', 'SUBS'];

async function keyFor(raw) {
  if (!(raw instanceof Uint8Array) || raw.byteLength !== 32) throw new Error('Invalid archive key');
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function sealKvBackup(source, rawKey, now, retentionMs) {
  if (!Number.isSafeInteger(retentionMs) || retentionMs < 1 || retentionMs > 30 * 86400000) {
    throw new Error('Invalid archive retention');
  }
  const key = await keyFor(rawKey);
  const entries = [];
  for (const namespace of names) {
    const kv = source[namespace];
    let cursor;
    for (;;) {
      const page = await kv.list({limit: 100, ...(cursor && {cursor})});
      for (const {name, expiration} of page.keys) {
        const {value, metadata} = await kv.getWithMetadata(name, {type: 'arrayBuffer'});
        if (value === null) throw new Error('KV changed during snapshot');
        entries.push({namespace, name, expiration, metadata, value: encode(value)});
      }
      if (page.list_complete) break;
      if (!page.cursor || page.cursor === cursor) throw new Error('Incomplete KV listing');
      cursor = page.cursor;
    }
  }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const payload = encoder.encode(JSON.stringify({expiresAt: now + retentionMs, entries}));
  const sealed = await crypto.subtle.encrypt({name: 'AES-GCM', iv, additionalData: context}, key, payload);
  return {version: 1, iv: encode(iv), ciphertext: encode(sealed)};
}

export async function restoreKvBackup(archive, rawKey, target, deletionRegister, now, targetIds) {
  if (archive.version !== 1 || !deletionRegister || typeof deletionRegister.reserveRestoreTargets !== 'function' ||
      !targetIds || !names.every(name => typeof targetIds[name] === 'string' && /^[a-f0-9]{32}$/.test(targetIds[name])) ||
      targetIds.USERS === targetIds.SUBS) throw new Error('Invalid restore context');
  const opened = await crypto.subtle.decrypt({name: 'AES-GCM', iv: decode(archive.iv), additionalData: context},
    await keyFor(rawKey), decode(archive.ciphertext));
  const {expiresAt, entries} = JSON.parse(decoder.decode(opened));
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= now || !Array.isArray(entries)) throw new Error('Archive expired or invalid');
  // A stale empty KV listing cannot authorize a second restore. Atomically
  // reserve the independently verified physical destination IDs in durable
  // storage before consulting KV or performing any write. Failure is terminal
  // for both targets; the operator must quarantine them, not retry in place.
  if (!await deletionRegister.reserveRestoreTargets(names.map(name => targetIds[name]))) throw new Error('Restore targets already reserved; quarantine');
  for (const name of names) {
    const page = await target[name].list({limit: 1});
    if (page.keys.length || !page.list_complete) throw new Error('Restore requires empty targets');
  }
  const restored = {accounts: 0, subscriptions: 0};
  const pending = [];
  const isErased = entry => entry.namespace === 'USERS' ? deletionRegister.hasAccount(entry.name.slice(5))
    : deletionRegister.hasPushKey(entry.name);
  for (const entry of entries) {
    if (!names.includes(entry.namespace)) throw new Error('Unknown KV namespace');
    // Legacy sessions are deliberately invalidated on cutover and rollback.
    if (entry.namespace === 'USERS' && !entry.name.startsWith('user:')) continue;
    if (entry.expiration && entry.expiration <= Math.ceil(now / 1000) + 60) continue;
    const erased = await isErased(entry);
    if (!erased) pending.push(entry);
  }
  const written = [];
  for (const entry of pending) {
    if (await isErased(entry)) continue;
    await target[entry.namespace].put(entry.name, decode(entry.value), {
      ...(entry.expiration && {expiration: entry.expiration}),
      ...(entry.metadata != null && {metadata: entry.metadata}),
    });
    restored[entry.namespace === 'USERS' ? 'accounts' : 'subscriptions']++;
    written.push(entry);
  }
  // The copy remains isolated throughout. Replay any newly recorded erasures
  // before reporting counts. Freeze or reconcile again at actual cutover.
  for (const entry of written) if (await isErased(entry)) {
    await target[entry.namespace].delete(entry.name);
    restored[entry.namespace === 'USERS' ? 'accounts' : 'subscriptions']--;
  }
  return restored;
}
