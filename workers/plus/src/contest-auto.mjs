import {contestAdminAction, contestWindow} from './contest.mjs';
import {contestMailEnabled} from './brevo.mjs';

const hour = 3600000;
const handle = /^[a-z0-9._]{1,30}$/;

function readChecks(report, owner, edition, close, now) {
  if (!report || report.edition !== edition || report.owner !== owner ||
      !Number.isSafeInteger(report.checkedAt) || report.checkedAt < close ||
      report.checkedAt > now || now - report.checkedAt > hour ||
      !Array.isArray(report.results) || !report.results.length) return null;
  const checks = new Map();
  for (const item of report.results) {
    if (typeof item?.instagram !== 'string' || !handle.test(item.instagram) ||
        typeof item.follows !== 'boolean' || checks.has(item.instagram)) return null;
    checks.set(item.instagram, item.follows);
  }
  return checks;
}

export async function closeContest(store, env, clock = Date.now) {
  const {opensAt, closesAt} = contestWindow(env, clock());
  let state = 'unavailable';
  try {
    state = await processEdition(store, env, clock, opensAt, closesAt);
    return state;
  } finally {
    if (opensAt && !['disabled', 'outside_window', 'sent', 'pending', 'sending', 'removed'].includes(state)) {
      store.sql.exec('INSERT OR REPLACE INTO contest_check_status VALUES (?, ?, ?)', opensAt, state, clock());
    }
  }
}

async function processEdition(store, env, clock, opensAt, closesAt) {
  if (!opensAt || env.CONTEST_AUTO_EDITION !== String(opensAt)) return 'disabled';
  const now = clock();
  if (now < closesAt || now >= closesAt + 24 * hour) return 'outside_window';
  if (!contestMailEnabled(env) || !handle.test(env.CONTEST_OWNER || '') ||
      Boolean(env.CONTEST_CHECKS) === Boolean(env.CONTEST_REPORTS)) return 'configuration';
  const {winner, entries} = store.contestAdmin(opensAt, 0);
  // Ne jamais envoyer un tirage manuel ni reprendre un envoi incertain.
  if (winner) return winner.delivery;
  if (!entries.length) return 'empty';
  if (store.row('SELECT 1 FROM contest_verified WHERE edition = ?', opensAt)) return 'review';
  const report = env.CONTEST_REPORTS
    ? await env.CONTEST_REPORTS.get('checks:' + opensAt, 'json')
    : await requestChecks(store, env, opensAt);
  const at = clock();
  if (at >= closesAt + 24 * hour) return 'outside_window';
  const checks = readChecks(report, env.CONTEST_OWNER, opensAt, closesAt, at);
  if (!checks) return 'waiting';
  try {
    const draw = await store.drawContest(opensAt, at, checks);
    if (!draw.automatic) return draw.delivery;
    await contestAdminAction(store, env, '/contest/send', {}, at);
    return 'sent';
  } catch (error) {
    if (error.message === 'contest_no_eligible_entries') return 'no_eligible';
    if (error.message === 'contest_review_required') return 'review';
    if (['contest_mail_review', 'contest_delivery_unavailable'].includes(error.message)) {
      return store.contestAdmin(opensAt, 0).winner?.delivery ?? 'review';
    }
    throw error;
  }
}

async function requestChecks(store, env, opensAt) {
  const participants = store.sql.exec(
    'SELECT instagram FROM contest_entry WHERE edition = ? ORDER BY instagram', opensAt
  ).toArray().map(row => row.instagram);
  const response = await env.CONTEST_CHECKS.fetch('https://checks.internal/verify', {
    method: 'POST', redirect: 'manual', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({edition: opensAt, owner: env.CONTEST_OWNER, participants}),
  });
  return response.status === 200 ? response.json() : null;
}
