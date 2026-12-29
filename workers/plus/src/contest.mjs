import {LedgerError} from './features.mjs';
import {contestMailEnabled, sendContestPrize} from './brevo.mjs';

export const contestAdminRoutes = new Set(['/contest/admin', '/contest/verify', '/contest/draw', '/contest/send']);

export function contestWindow(env, now) {
  const opening = env.CONTEST_OPENS_AT;
  const opensAt = typeof opening === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/.test(opening) ? Date.parse(opening) : NaN;
  if (!Number.isFinite(opensAt)) return {open: false};
  const closesAt = opensAt + 4 * 86400000;
  return {open: opensAt <= now && now < closesAt, opensAt, closesAt};
}

const contactEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const publicEntry = /^ig:[a-z0-9._]{1,30}$/;

export function registerContest(ledger, env, data, now, direct = false) {
  const edition = contestWindow(env, now);
  if (!edition.open) throw new LedgerError('contest_closed', 409);
  const name = typeof data.name === 'string' ? data.name.trim() : '';
  const instagram = typeof data.instagram === 'string' ? data.instagram.trim().replace(/^@/, '').toLowerCase() : '';
  const email = typeof data.email === 'string' ? data.email.trim() : '';
  if (!/^[\p{L}\p{M}\p{N}_. -]{2,30}$/u.test(name) || !/[\p{L}\p{N}]/u.test(name) ||
      !/^[a-z0-9._]{1,30}$/.test(instagram) || data.follows !== true ||
      email.length > 254 || !contactEmail.test(email)) throw new LedgerError('contest_invalid');
  if (direct) {
    if (!/^[a-f0-9]{64}$/.test(data.rateKey)) throw new LedgerError('contest_invalid');
    ledger.limit(data.rateKey, 'contest-entry', now, 12, 3600000);
    ledger.registerContest(edition.opensAt, 'ig:' + instagram, email, name, instagram, now);
  } else {
    ledger.registerContest(edition.opensAt, data.account, email, name, instagram, now);
  }
  return {registered: true};
}

export async function contestAdminAction(ledger, env, action, data, now) {
  const {opensAt: edition, closesAt} = contestWindow(env, now);
  if (!edition) throw new LedgerError('contest_unconfigured', 409);
  if (action === '/contest/admin') {
    const offset = data.offset ?? 0;
    if (!Number.isSafeInteger(offset) || offset < 0) throw new LedgerError('invalid_request');
    const last = ledger.row('SELECT state, checkedAt FROM contest_check_status WHERE edition = ?', edition);
    const automation = env.CONTEST_AUTO_EDITION !== String(edition) ? 'disabled'
      : now < closesAt ? 'scheduled'
      : now >= closesAt + 86400000 ? 'expired'
      : last?.state ?? 'not_started';
    return {...ledger.contestAdmin(edition, offset), automation, lastCheck: last?.checkedAt ?? null, canDraw: now >= closesAt, mailEnabled: contestMailEnabled(env)};
  }
  if (action === '/contest/verify') {
    if (!(/^[a-f0-9]{64}$/.test(data.account) || publicEntry.test(data.account)) || typeof data.verified !== 'boolean') throw new LedgerError('invalid_request');
    ledger.verifyContest(edition, data.account, data.verified);
    return {updated: true};
  }
  if (now < closesAt) throw new LedgerError('contest_still_open', 409);
  if (action === '/contest/draw') return ledger.drawContest(edition, now);
  if (!contestMailEnabled(env)) throw new LedgerError('contest_mail_disabled', 409);
  const winner = ledger.startContestDelivery(edition);
  try {
    await sendContestPrize(env, winner);
  } catch {
    ledger.finishContestDelivery(edition, false);
    throw new LedgerError('contest_mail_review', 409);
  }
  ledger.finishContestDelivery(edition, true);
  return {delivery: 'sent'};
}
