import {issueGuestToken} from './guest-credits.mjs';
import {contestAdminRoutes} from './contest.mjs';
import {accountGateway, accountRequest} from './account-gateway.mjs';
import {forwardPlus, accountIdentity} from './proxy.mjs';
import {nearby} from './advanced.mjs';
import {handleEspagne, handleItalie} from './legacy-prices.mjs';
import {countryValid} from './country-profile.mjs';
import {adminActivityDevices, adminActivityPeople, adminActivityRanking, adminOverview} from './admin-activity.mjs';

const encoder = new TextEncoder();
const oldAccountRoutes = new Set(['/register', '/verify-email']);
const oldAlertRoutes = new Set(['/subscribe', '/unsubscribe', '/update-names']);
const sensitive = new Set(['/track', '/admin/stats', '/admin/day-users', '/admin/users', '/account/migration/claim', '/account/migration/review', ...oldAlertRoutes]);
const analyticsCutoverDay = '2026-12-10';
const countryNames = new Set(['france', 'espagne', 'italie']);
const publicPricePaths = new Set(['/', '/es', '/it']);
const frenchCache = new Map();
async function frenchPrices(input) {
  const key = [input.lat, input.lon, input.dist].join(',');
  const cached = frenchCache.get(key);
  if (cached && cached.until > Date.now()) return cached.results.slice(0, input.limit);
  const results = await nearby({lat: input.lat, lon: input.lon}, input.dist);
  if (frenchCache.size >= 100) frenchCache.delete(frenchCache.keys().next().value);
  frenchCache.set(key, {results, until: Date.now() + 600000});
  return results.slice(0, input.limit);
}

export async function boundedJson(request, max = 20000) {
  if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json' || !request.body) return null;
  const reader = request.body.getReader(), decoder = new TextDecoder();
  let total = 0, body = '';
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) { void reader.cancel().catch(() => {}); return null; }
    body += decoder.decode(value, {stream: true});
  }
  try {
    const result = JSON.parse(body + decoder.decode());
    return result && typeof result === 'object' && !Array.isArray(result) ? result : null;
  } catch { return null; }
}

async function identity(request, env) {
  const token = request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  if (!token) return null;
  const response = await accountRequest(env, '/identity', {token});
  if (!response.ok) return null;
  const result = await response.json();
  if (!result.email || !Number.isSafeInteger(result.created)) return null;
  if (await registry(env).hasAccountIdentity(await accountIdentity(result.email, result.created))) return null;
  return result;
}
const registry = env => env.MIGRATION_REGISTRY.getByName('independent-registry');

async function keyMatches(input, expected) {
  if (typeof input !== 'string' || input.length > 256 || typeof expected !== 'string' || expected.length < 32) return false;
  const [left, right] = await Promise.all([input, expected].map(v => crypto.subtle.digest('SHA-256', encoder.encode(v))));
  return new Uint8Array(left).reduce((n, byte, i) => n | (byte ^ new Uint8Array(right)[i]), 0) === 0;
}

function validPriceInput(url) {
  const lat = Number(url.searchParams.get('lat')), lon = Number(url.searchParams.get('lon'));
  const dist = Number(url.searchParams.get('dist') ?? 10), limit = Number(url.searchParams.get('limit') ?? 100);
  if (!url.searchParams.get('lat')?.trim() || !url.searchParams.get('lon')?.trim() ||
      !Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lon) || Math.abs(lon) > 180 ||
      !Number.isFinite(dist) || dist <= 0 || dist > 200 || !Number.isInteger(limit) || limit < 1 || limit > 100) return null;
  return {lat, lon, dist, limit};
}

// This Worker is a cutover candidate, tested separately; it never calls the
// historical account, administration or notification routes. Billing is
// opt-in; fixture Workers always keep it disabled.
export async function migrationProxyFetch(request, env, ctx) {
  const url = new URL(request.url);
  const {pathname} = url;
  const origin = request.headers.get('Origin');
  const headers = {'Cache-Control': 'no-store', 'Content-Type': 'application/json', Vary: 'Origin',
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'"};
  const reply = (body, status = 200) => Response.json(body, {status, headers});
  if (origin && origin !== env.PROXY_ALLOWED_ORIGIN && origin !== url.origin) return reply({error: 'origin_forbidden'}, 403);
  if (origin) headers['Access-Control-Allow-Origin'] = origin;
  if (request.method === 'OPTIONS') return new Response(null, {status: 204, headers: {
    ...headers, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Key',
  }});
  try {
    if (pathname === '/release-ready') {
      if (request.method !== 'GET') return reply({error: 'method_not_allowed'}, 405);
      const configured = env.PROXY_RELEASE_READY === '1' && env.REHEARSAL_FIXTURE_ONLY !== '1' &&
        env.SECURE_ACCOUNTS && env.MIGRATION_REGISTRY && env.LEGACY_USERS && env.LEGACY_SUBS &&
        env.DB_STATS && env.DB_ITALIE && env.PLUS && env.VERIFICATION_MAIL;
      let ready = false;
      if (configured && await registry(env).inventoryReady()) {
        try {
          const tools = await env.PLUS.fetch('https://plus.internal/internal/credit-tools-ready', {
            signal: AbortSignal.timeout(3000),
          });
          ready = tools.ok && (await tools.json()).ready === true;
        } catch {
          ready = false;
        }
      }
      return reply({ready}, ready ? 200 : 503);
    }
    if (publicPricePaths.has(pathname)) {
      if (request.method !== 'GET') return reply({error: 'method_not_allowed'}, 405);
      const input = validPriceInput(url);
      if (!input) return reply({error: 'invalid_coordinates'}, 400);
      if (pathname === '/es') return await handleEspagne(request, ctx, headers);
      if (pathname === '/it') return await handleItalie(request, env, ctx, headers);
      return reply({results: await frenchPrices(input)});
    }

    if (!env.MIGRATION_REGISTRY || !env.SECURE_ACCOUNTS) return reply({error: 'account_unavailable'}, 503);
    const ip = request.headers.get('CF-Connecting-IP');
    const network = typeof ip === 'string' && ip.length <= 80 && ip;
    const isAdmin = async () => keyMatches(request.headers.get('X-Admin-Key'), env.ADMIN_SECRET);

    if (pathname.startsWith('/plus/')) {
      const billingEnabled = env.PLUS_BILLING_LIVE === '1' && env.REHEARSAL_FIXTURE_ONLY !== '1';
      if (pathname.startsWith('/plus/simulation/') ||
          (!billingEnabled && ['/plus/checkout', '/plus/portal', '/plus/stripe/webhook'].includes(pathname))) {
        return reply({error: 'not_found'}, 404);
      }
      if (request.method !== 'POST') return reply({error: 'method_not_allowed'}, 405);
      if (pathname === '/plus/guest') {
        if (!env.PLUS_ADMIN_TOKEN) return reply({error:'plus_unavailable'}, 503);
        if (!network || !await registry(env).limit('guest-credits-network', ip, 30, 86400000)) {
          return reply({error:'rate_limited'}, 429);
        }
        return reply({token:await issueGuestToken(env.PLUS_ADMIN_TOKEN)});
      }
      if (contestAdminRoutes.has(pathname.slice(5)) || ['/plus/issue', '/plus/gifts', '/plus/gifts/uses'].includes(pathname)) {
        if (!network) return reply({error: 'rate_limited'}, 429);
        if (!await isAdmin()) {
          if (!await registry(env).limit('admin-invalid-key', ip, 12)) return reply({error: 'rate_limited'}, 429);
          return reply({error: 'admin_required'}, 403);
        }
        if (pathname === '/plus/issue' && !await registry(env).limit('admin-issue-network', ip, 12)) {
          return reply({error: 'rate_limited'}, 429);
        }
        if (contestAdminRoutes.has(pathname.slice(5)) &&
            !await registry(env).limit('admin-contest-network', ip, 60)) return reply({error: 'rate_limited'}, 429);
        const body = await boundedJson(request, 2000);
        if (!body) return reply({error: 'invalid_request'}, 400);
        const safe = new Request(request.url, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
        return await forwardPlus(safe, env, headers, identity, () => true);
      }
      if (pathname === '/plus/stripe/webhook') {
        return await forwardPlus(request, env, headers, identity, () => false);
      }
      const directContest = pathname === '/plus/contest/enter';
      if (directContest && !network) return reply({error: 'rate_limited'}, 429);
      const body = await boundedJson(request, directContest ? 1500 : 12000);
      if (!body) return reply({error: 'invalid_request'}, 400);
      const safe = new Request(request.url, {method: 'POST', headers: {'Content-Type': 'application/json',
        Authorization: request.headers.get('Authorization') || '',
        ...(directContest ? {'CF-Connecting-IP': ip} : {})}, body: JSON.stringify(body)});
      return await forwardPlus(safe, env, headers, identity, () => false);
    }
    if (oldAccountRoutes.has(pathname) && request.method === 'POST') {
      // Existing addresses are reserved until ownership review. Never import
      // merely because a mailbox is accessible or the user knows an old password.
      if (!network || !await registry(env).limit('signup-network', ip, 18)) return reply({error: 'rate_limited'}, 429);
      const body = await boundedJson(request.clone());
      if (!body) return reply({error: 'invalid_request'}, 400);
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      if (!await registry(env).signupAllowed(email)) {
        return pathname === '/register' ? reply({verificationRequired: true}, 202) : reply({error: 'verification_invalid'}, 400);
      }
      return await accountGateway(request, env, env.PROXY_ALLOWED_ORIGIN);
    }
    if (pathname === '/account/migration/review') {
      if (request.method !== 'POST') return reply({error: 'method_not_allowed'}, 405);
      if (!network || !await registry(env).limit('review-network', ip, 6, 3600000)) return reply({error: 'rate_limited'}, 429);
      const body = await boundedJson(request, 2000);
      const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
      if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
          !['review', 'appeal'].includes(body?.kind) ||
          !await registry(env).limit('review-address', email, 3, 86400000)) return reply({error: 'invalid_request'}, 400);
      const reference = await registry(env).requestReview(email, body.kind, body.parent);
      return reply({accepted: true, reference}, 202);
    }
    if (pathname === '/account/migration/claim') {
      if (request.method !== 'POST') return reply({error: 'method_not_allowed'}, 405);
      if (!network || !await registry(env).limit('claim-network', ip, 12)) return reply({error: 'rate_limited'}, 429);
      const body = await boundedJson(request, 2000);
      if (!body) return reply({error: 'invalid_request'}, 400);
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
          !await registry(env).limit('claim-address', email, 5)) return reply({error: 'claim_invalid'}, 400);
      if (!await registry(env).claim(email, body.claim)) return reply({error: 'claim_invalid'}, 400);
      // The account has no password or session. Mailbox verification is the
      // normal secure recovery flow, not implicit in the capability.
      await accountRequest(env, '/recover', {email, ip});
      return reply({accepted: true}, 202);
    }
    const account = accountGateway(request, env, env.PROXY_ALLOWED_ORIGIN);
    if (account) return await account;

    if (oldAlertRoutes.has(pathname)) {
      if (request.method !== 'POST') return reply({error: 'method_not_allowed'}, 405);
      const owner = await identity(request, env);
      if (!owner) return reply({error: 'authentication_required'}, 401);
      if (!await registry(env).limit('legacy-alert', await accountIdentity(owner.email, owner.created), 20)) return reply({error: 'rate_limited'}, 429);
      // All new alerts use the verified-credit Plus path; do not give an
      // obsolete client a free, unauthenticated bypass.
      if (pathname === '/subscribe') return reply({error: 'use_current_alerts'}, 410);
      const body = await boundedJson(request, 5000);
      if (!body || (pathname === '/update-names' && !Object.hasOwn(body, 'names'))) return reply({error: 'invalid_request'}, 400);
      const ok = await registry(env).managePush(owner, body.key, pathname === '/update-names' ? body.names : undefined);
      return ok ? reply({ok: true}) : reply({error: 'not_found'}, 404);
    }
    if (pathname === '/track') {
      if (request.method !== 'POST') return reply({error: 'method_not_allowed'}, 405);
      if (!network || !await registry(env).limit('track-network', ip, 30, 60000)) return reply({error: 'rate_limited'}, 429);
      const body = await boundedJson(request, 2000);
      if (typeof body?.uid !== 'string' || !/^[a-zA-Z0-9-]{10,60}$/.test(body.uid)) return reply({error: 'invalid_request'}, 400);
      if (!await registry(env).limit('track-total', 'all', 10000, 86400000)) return reply({error: 'rate_limited'}, 429);
      const country = countryNames.has(body.pays) ? body.pays : null;
      const day = new Date().toISOString().slice(0, 10);
      const uid = await registry(env).dailyUid(body.uid, day);
      if (env.ADMIN_ACTIVITY === '1' && country) {
        if (body.visit !== true && body.identify !== true) return reply({ok: true});
        const owner = await identity(request, env);
        if (body.visit !== true && !owner) return reply({ok: true});
        const activity = env.DB_STATS.prepare(`INSERT INTO admin_activity(jour, pays, uid, connections, email)
          VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(jour, pays, uid) DO UPDATE SET
          connections = admin_activity.connections + excluded.connections,
          email = COALESCE(excluded.email, admin_activity.email)`)
          .bind(day, country, uid, Number(body.visit === true), owner?.email ?? null);
        if (owner && env.ADMIN_ACTIVITY_HISTORY === '1') {
          await env.DB_STATS.batch([activity, env.DB_STATS.prepare(
            'INSERT OR IGNORE INTO admin_account_days(email, jour, pays) VALUES (?1, ?2, ?3)'
          ).bind(owner.email, day, country)]);
        } else {
          await activity.run();
        }
        return reply({ok: true});
      }
      // Daily pseudonymous unique devices. Ignore client-provided email and
      // city; no geolocation via request.cf and no per-request schema DDL.
      await env.DB_STATS.prepare('INSERT OR IGNORE INTO usage_days(uid, jour, pays) VALUES (?1, ?2, ?3)').bind(uid, day, country).run();
      return reply({ok: true});
    }
    if (pathname.startsWith('/admin/')) {
      if (request.method !== (pathname === '/admin/users' ? 'POST' : 'GET')) return reply({error: 'method_not_allowed'}, 405);
      if (!network) return reply({error: 'rate_limited'}, 429);
      if (!await isAdmin()) {
        if (!await registry(env).limit('admin-invalid-key', ip, 12)) return reply({error: 'rate_limited'}, 429);
        return reply({error: 'admin_required'}, 403);
      }
      if (['/admin/overview', '/admin/activity-users', '/admin/activity-ranking'].includes(pathname)) {
        const scope = url.searchParams.get('scope') ?? 'france';
        if (scope !== 'total' && !countryNames.has(scope)) return reply({error: 'invalid_request'}, 400);
        if (env.ADMIN_ACTIVITY !== '1') return reply({error: 'service_unavailable'}, 503);
        if (pathname === '/admin/activity-ranking') {
          if (env.ADMIN_ACTIVITY_HISTORY !== '1') return reply({error: 'service_unavailable'}, 503);
          const now = new Date();
          const currentYear = now.getUTCFullYear();
          const year = Number(url.searchParams.get('year') ?? currentYear);
          if (year !== currentYear && year !== currentYear - 1) return reply({error: 'invalid_request'}, 400);
          return reply(await adminActivityRanking(env.DB_STATS, scope, year, now));
        }
        const deviceRows = url.searchParams.get('rows') === 'devices';
        if (pathname === '/admin/activity-users') {
          const offset = Number(url.searchParams.get('offset'));
          const today = new Date();
          const day = url.searchParams.get('day') ?? today.toISOString().slice(0, 10);
          const selected = Date.parse(day + 'T00:00:00Z');
          if (!Number.isSafeInteger(offset) || offset < 0 || offset > 10000 ||
              !/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(selected) ||
              new Date(selected).toISOString().slice(0, 10) !== day || selected > today.getTime() ||
              selected < today.getTime() - 366 * 86400000) return reply({error: 'invalid_request'}, 400);
          return reply(await (deviceRows ? adminActivityDevices : adminActivityPeople)(env.DB_STATS, scope, day, offset));
        }
        return reply(await adminOverview(env.DB_STATS, scope, new Date(), deviceRows));
      }
      if (pathname === '/admin/day-users') return reply({error: 'personal_export_disabled'}, 410);
      if (pathname === '/admin/users') {
        const query = await boundedJson(request, 2000);
        if (!query || typeof query.cursor !== 'string' || query.cursor.length > 1024 ||
            !['current', 'legacy'].includes(query.source)) return reply({error: 'invalid_request'}, 400);
        const {source, cursor, country = 'total'} = query;
        if (country !== 'total' && !countryNames.has(country)) return reply({error: 'invalid_request'}, 400);
        const page = source === 'legacy' ? await registry(env).adminLegacyAccounts(cursor) :
          await env.SECURE_ACCOUNTS.getByName('accounts').adminAccounts(cursor);
        if (!page.accounts.length) return reply(page);
        const parameters = page.accounts.map((_, index) => '?' + (index + 1)).join(',');
        const recent = await env.DB_STATS.prepare(`SELECT email, pays, ville FROM (
          SELECT email, pays, ville, ROW_NUMBER() OVER (PARTITION BY email ORDER BY jour DESC, uid) AS ranked
          FROM usage_days WHERE email IN (${parameters}) AND (ville IS NOT NULL OR pays IS NOT NULL)
        ) WHERE ranked = 1`).bind(...page.accounts.map(account => account.email)).all();
        const places = new Map(recent.results.map(row => [row.email, row]));
        return reply({...page, accounts: page.accounts.map(account => {
          const place = places.get(account.email);
          return {...account, historicalCity: place?.ville || null,
            historicalCountry: countryValid(place?.pays) ? place.pays : null};
        }).filter(account => country === 'total' ||
          (account.countries.length ? account.countries.includes(country) : account.historicalCountry === country))});
      }
      if (pathname !== '/admin/stats') return reply({error: 'not_found'}, 404);
      const today = new Date().toISOString().slice(0, 10);
      const date = new Date(today + 'T00:00:00Z');
      date.setUTCDate(date.getUTCDate() - 29);
      const start = date.toISOString().slice(0, 10);
      // The new identifier rotates daily. The historical unique-device count
      // uses only whole days from before the production cutover.
      const [result, totals] = await Promise.all([
        env.DB_STATS.prepare('SELECT jour, pays, COUNT(*) AS n FROM usage_days WHERE jour BETWEEN ?1 AND ?2 GROUP BY jour, pays').bind(start, today).all(),
        env.DB_STATS.prepare('SELECT COUNT(*) AS visits, COUNT(DISTINCT CASE WHEN jour < ?1 THEN uid END) AS historicalDevices FROM usage_days').bind(analyticsCutoverDay).first(),
      ]);
      const byDay = new Map();
      for (const row of result.results) {
        const countries = byDay.get(row.jour) ?? {france: 0, espagne: 0, italie: 0, unknown: 0};
        countries[countryNames.has(row.pays) ? row.pays : 'unknown'] += row.n;
        byDay.set(row.jour, countries);
      }
      const last30 = Array.from({length: 30}, (_, i) => {
        const day = new Date(date.getTime() + i * 86400000).toISOString().slice(0, 10);
        const countries = byDay.get(day) ?? {france: 0, espagne: 0, italie: 0, unknown: 0};
        return {date: day, count: Object.values(countries).reduce((sum, count) => sum + count, 0), countries};
      });
      return reply({ok: true, today: last30.at(-1).count, ...totals, last7: last30.slice(-7), last30});
    }
    return reply({error: sensitive.has(pathname) ? 'unavailable' : 'not_found'}, 404);
  } catch {
    // Do not publish addresses, tokens, KV values or provider error bodies.
    return reply({error: 'service_unavailable'}, 503);
  }
}
