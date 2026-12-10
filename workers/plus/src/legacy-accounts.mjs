const accountKey = email => 'user:' + email;
const alertKey = /^sub_\d+_[a-z0-9]+$/i;

export async function legacySessions(users, email) {
  const keys = [];
  let cursor;
  for (;;) {
    const page = await users.list({prefix: 'session:', limit: 500, ...(cursor && {cursor})});
    for (const {name} of page.keys) if (await users.get(name) === email) keys.push(name);
    if (page.list_complete) return keys;
    if (!page.cursor || page.cursor === cursor) throw new Error('Legacy session inventory incomplete');
    cursor = page.cursor;
  }
}

export function legacyProfile(record, email) {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email !== email.trim().toLowerCase() ||
      !record || record.email !== email || !Number.isSafeInteger(record.cree) || record.cree <= 0) {
    throw new Error('Invalid legacy account');
  }
  const data = record.donnees;
  if (!data || Array.isArray(data) || typeof data !== 'object' || JSON.stringify(data).length > 16000) {
    throw new Error('Legacy account data requires review');
  }
  return {created: record.cree, data: JSON.stringify(data)};
}

// Input comes from a verified ownership inventory. Old push records have no
// email, so never guess ownership using device location or station names.
export async function eraseLegacyAccount({users, stats, subscriptions}, {
  email, sessionKeys, pushKeys,
}) {
  if (!users || !stats || !subscriptions || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      email !== email.trim().toLowerCase() || !Array.isArray(sessionKeys) || !Array.isArray(pushKeys) ||
      !sessionKeys.every(key => /^session:[A-Za-z0-9_-]{43}$/.test(key)) ||
      !pushKeys.every(key => alertKey.test(key))) {
    throw new Error('Incomplete legacy erasure manifest');
  }
  const allSessions = new Set([...sessionKeys, ...await legacySessions(users, email)]);
  for (const key of allSessions) {
    const owner = await users.get(key);
    if (owner !== null && owner !== email) throw new Error('Legacy session ownership mismatch');
  }
  for (const key of allSessions) await users.delete(key);
  for (const key of pushKeys) await subscriptions.delete(key);
  // Never infer that all anonymous days on a shared browser belong to this account.
  await stats.prepare('DELETE FROM usage_days WHERE email = ?1').bind(email).run();
  await users.delete(accountKey(email));
}
