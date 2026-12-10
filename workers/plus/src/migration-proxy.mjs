import {accountGateway, accountRequest} from './account-gateway.mjs';
import {forwardPlus, accountIdentity} from './proxy.mjs';
import {nearby} from './advanced.mjs';
import {handleEspagne, handleItalie} from './legacy-prices.mjs';

const encoder = new TextEncoder();
const oldAccountRoutes = new Set(['/register', '/verify-email']);
const oldAlertRoutes = new Set(['/subscribe', '/unsubscribe', '/update-names']);
const sensitive = new Set(['/track', '/admin/stats', '/admin/day-users', '/admin/users', '/account/migration/claim', '/account/migration/review', ...oldAlertRoutes]);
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
      const ready = Boolean(configured && await registry(env).inventoryReady());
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
      if (pathname === '/plus/issue' || pathname.startsWith('/plus/simulation/') ||
          (!billingEnabled && ['/plus/checkout', '/plus/portal', '/plus/stripe/webhook'].includes(pathname))) {
        return reply({error: 'not_found'}, 404);
      }
      if (request.method !== 'POST') return reply({error: 'method_not_allowed'}, 405);
      if (pathname === '/plus/stripe/webhook') {
        return await forwardPlus(request, env, headers, identity, () => false);
      }
      const body = await boundedJson(request, 12000);
      if (!body) return reply({error: 'invalid_request'}, 400);
      const safe = new Request(request.url, {method: 'POST', headers: {'Content-Type': 'application/json',
        Authorization: request.headers.get('Authorization') || ''}, body: JSON.stringify(body)});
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
      // Daily pseudonymous unique devices. Ignore client-provided email and
      // city; no geolocation via request.cf and no per-request schema DDL.
      await env.DB_STATS.prepare('INSERT OR IGNORE INTO usage_days(uid, jour, pays) VALUES (?1, ?2, ?3)').bind(uid, day, country).run();
      return reply({ok: true});
    }
    if (pathname.startsWith('/admin/')) {
      if (request.method !== 'GET') return reply({error: 'method_not_allowed'}, 405);
      if (!network || !await registry(env).limit('admin-network', ip, 12)) return reply({error: 'rate_limited'}, 429);
      if (!await isAdmin()) return reply({error: 'admin_required'}, 403);
      // Former routes disclosed e-mail and location. Do not forward them.
      if (pathname === '/admin/users' || pathname === '/admin/day-users') return reply({error: 'personal_export_disabled'}, 410);
      if (pathname !== '/admin/stats') return reply({error: 'not_found'}, 404);
      const today = new Date().toISOString().slice(0, 10);
      const date = new Date(today + 'T00:00:00Z');
      date.setUTCDate(date.getUTCDate() - 29);
      const start = date.toISOString().slice(0, 10);
      const result = await env.DB_STATS.prepare('SELECT jour, COUNT(*) AS n FROM usage_days WHERE jour BETWEEN ?1 AND ?2 GROUP BY jour ORDER BY jour').bind(start, today).all();
      const byDay = new Map(result.results.map(row => [row.jour, row.n]));
      const last30 = Array.from({length: 30}, (_, i) => {
        const day = new Date(date.getTime() + i * 86400000).toISOString().slice(0, 10);
        return {date: day, count: byDay.get(day) || 0};
      });
      return reply({ok: true, today: byDay.get(today) || 0, last7: last30.slice(-7), last30});
    }
    return reply({error: sensitive.has(pathname) ? 'unavailable' : 'not_found'}, 404);
  } catch {
    // Do not publish addresses, tokens, KV values or provider error bodies.
    return reply({error: 'service_unavailable'}, 503);
  }
}
