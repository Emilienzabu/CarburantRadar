import {LedgerError} from './features.mjs';

export function contestWindow(env, now) {
  const opening = env.CONTEST_OPENS_AT;
  const opensAt = typeof opening === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/.test(opening) ? Date.parse(opening) : NaN;
  if (!Number.isFinite(opensAt)) return {open: false};
  const closesAt = opensAt + 4 * 86400000;
  return {open: opensAt <= now && now < closesAt, opensAt, closesAt};
}

export function registerContest(ledger, env, data, now) {
  const edition = contestWindow(env, now);
  if (!edition.open) throw new LedgerError('contest_closed', 409);
  const name = typeof data.name === 'string' ? data.name.trim() : '';
  const instagram = typeof data.instagram === 'string' ? data.instagram.trim().replace(/^@/, '').toLowerCase() : '';
  if (!/^[\p{L}\p{M}\p{N}_. -]{2,30}$/u.test(name) || !/[\p{L}\p{N}]/u.test(name) ||
      !/^[a-z0-9._]{1,30}$/.test(instagram) || data.follows !== true ||
      typeof data.email !== 'string' || data.email.length > 254) throw new LedgerError('contest_invalid');
  ledger.registerContest(edition.opensAt, data.account, data.email, name, instagram, now);
  return {registered: true};
}
