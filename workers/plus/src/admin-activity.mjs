const dayMs = 86400000;
const cutoverDay = '2026-12-10';
const dateKey = date => date.toISOString().slice(0, 10);
export function activityRetentionStart(now, historyEnabled) {
  const date = new Date(now);
  if (historyEnabled) {
    const originalDay = date.getUTCDate();
    date.setUTCDate(1);
    date.setUTCFullYear(date.getUTCFullYear() - 1);
    const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
    date.setUTCDate(Math.min(originalDay, lastDay) + 1);
  }
  return dateKey(date);
}
const union = `
  SELECT uid, jour, pays, connections, email FROM admin_activity
  UNION ALL
  SELECT old.uid, old.jour, old.pays, NULL AS connections, NULL AS email FROM usage_days old
    WHERE NOT EXISTS (SELECT 1 FROM admin_activity current
      WHERE current.jour = old.jour AND current.pays = old.pays AND current.uid = old.uid)
`;

export async function adminActivityPeople(db, scope, today, offset = 0) {
  const {results} = await db.prepare(`SELECT email, COUNT(*) AS devices, SUM(connections) AS connections
    FROM admin_activity WHERE jour = ?1 AND (?2 = 'total' OR pays = ?2) AND email IS NOT NULL
    GROUP BY email ORDER BY email LIMIT 31 OFFSET ?3`).bind(today, scope, offset).all();
  return {people: results.slice(0, 30), peopleNext: results.length > 30 ? offset + 30 : null};
}

export async function adminActivityDevices(db, scope, today, offset = 0) {
  const {results} = await db.prepare(`WITH activity AS (${union})
    SELECT email, connections FROM activity
    WHERE jour = ?1 AND (?2 = 'total' OR pays = ?2) AND pays IN ('france','espagne','italie')
    ORDER BY email IS NULL, email, pays, uid LIMIT 31 OFFSET ?3`).bind(today, scope, offset).all();
  return {people: results.slice(0, 30), peopleNext: results.length > 30 ? offset + 30 : null};
}

export async function adminActivityRanking(db, scope, year, now = new Date()) {
  const oldest = activityRetentionStart(now, true);
  const today = dateKey(now);
  const start = year + '-01-01' > oldest ? year + '-01-01' : oldest;
  const end = year + '-12-31' < today ? year + '-12-31' : today;
  const {results} = await db.prepare(`WITH active AS (
    SELECT email, COUNT(DISTINCT jour) AS days FROM admin_account_days
    WHERE jour BETWEEN ?1 AND ?2 AND (?3 = 'total' OR pays = ?3)
    GROUP BY email
  ) SELECT email, days, RANK() OVER (ORDER BY days DESC) AS rank
    FROM active ORDER BY days DESC, email LIMIT 30`).bind(start, end, scope).all();
  return {accounts: results, start, end};
}

export async function adminOverview(db, scope, now = new Date(), deviceRows = false) {
  const today = dateKey(now);
  const yearAgo = new Date(today + 'T00:00:00Z');
  yearAgo.setUTCDate(yearAgo.getUTCDate() - 365);
  const [history, totals, people] = await Promise.all([
    db.prepare(`WITH activity AS (${union})
      SELECT jour, COUNT(*) AS devices, SUM(connections) AS connections,
        COUNT(*) FILTER (WHERE email IS NULL) AS anonymous,
        SUM(connections) FILTER (WHERE email IS NULL) AS anonymousConnections FROM activity
      WHERE jour BETWEEN ?1 AND ?2 AND (?3 = 'total' OR pays = ?3) AND pays IN ('france','espagne','italie')
      GROUP BY jour ORDER BY jour`).bind(dateKey(yearAgo), today, scope).all(),
    db.prepare(`WITH activity AS (${union})
      SELECT COUNT(*) AS devices, SUM(connections) AS connections,
        COUNT(DISTINCT CASE WHEN jour < ?1 THEN pays || ':' || uid END) AS historicDevices
      FROM activity WHERE (?2 = 'total' OR pays = ?2) AND pays IN ('france','espagne','italie')`).bind(cutoverDay, scope).first(),
    (deviceRows ? adminActivityDevices : adminActivityPeople)(db, scope, today),
  ]);
  const byDay = new Map(history.results.map(row => [row.jour, row]));
  const days = Array.from({length: 366}, (_, i) => {
    const date = dateKey(new Date(yearAgo.getTime() + i * dayMs));
    const data = byDay.get(date);
    return {date, devices: data?.devices ?? 0, connections: data?.connections ?? null, anonymous: data?.anonymous ?? 0,
      anonymousConnections: data?.anonymousConnections ?? null};
  });
  const first = today.slice(0, 7);
  const priorMonth = new Date(today + 'T00:00:00Z');
  priorMonth.setUTCDate(1);
  priorMonth.setUTCMonth(priorMonth.getUTCMonth() - 1);
  const previous = dateKey(priorMonth).slice(0, 7);
  const month = days.filter(day => day.date.startsWith(first));
  const compare = days.filter(day => day.date.startsWith(previous) && day.date.slice(8) <= today.slice(8));
  const summarize = days => ({
    devices: days.reduce((sum, day) => sum + day.devices, 0),
    connections: days.some(day => day.connections !== null)
      ? days.reduce((sum, day) => sum + (day.connections ?? 0), 0) : null,
  });
  const daily = days.at(-1);
  return {today, daily, monthly: summarize(month), previous: summarize(compare), totals, days, ...people};
}
