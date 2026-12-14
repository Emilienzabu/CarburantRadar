import {DurableObject} from 'cloudflare:workers';
import plus, {PlusState as BasePlusState} from './index.mjs';
import {nearby} from './advanced.mjs';
import {accountIdentity, forwardPlus} from './proxy.mjs';
import {issueGuest, verifyGuest} from './guest-credits.mjs';
import {Accounts} from './accounts.mjs';
import {accountGateway, accountRequest} from './account-gateway.mjs';
import {allowedTestRecipient, sendBrevo} from './brevo.mjs';
import {eraseBillingAccount} from './billing.mjs';
import {runMigrationFixtures} from '../test/migration-runtime.mjs';

export class PlusState extends BasePlusState {
  get preview() { return true; }

  async erasePreviewAccount(account) {
    try { await eraseBillingAccount(this.ledger, this.env, account, Date.now()); return {ok: true}; }
    catch (error) { if (error.status === 409) return {error: error.code}; throw error; }
  }
}

export class PreviewSecureAccounts extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    const send = async (email, kind, code) => {
      if (!env.BREVO_API_KEY) {
        console.warn('brevo_delivery', {stage: 'missing_secret'});
        throw new Error('Mail unavailable');
      }
      if (!allowedTestRecipient(env, email)) throw new Error('Mail unavailable');
      // One shard for every mail operation, with a rolling 24-hour budget.
      if (!this.accounts.limit('brevo:daily', Date.now(), 25, 86400000)) {
        console.warn('brevo_delivery', {stage: 'local_quota'});
        throw new Error('Mail quota reached');
      }
      return sendBrevo(env, email, kind, code);
    };
    this.accounts = new Accounts(ctx.storage, {
      deliver: (email, code, kind) => send(email, kind, code),
      notify: (email, kind) => send(email, kind),
      erase: async (email, created) => {
        const id = await accountIdentity(email, created);
        const result = await env.PLUS_STATE.getByName('credits-and-gifts').erasePreviewAccount(id);
        if (!result.ok) {
          throw Object.assign(new Error('Billing not closed'), {status: 409, code: result.error});
        }
      },
    });
  }

  fetch(request) { return this.accounts.fetch(request); }

  // Private recovery only, never exposed as a public account route.
  async resumeDeletion(email, created) {
    const response = await this.accounts.resumeDeletion(email, created);
    return {status: response.status, ...await response.json()};
  }

  async rehearseMigration() {
    const key = 'migration-fixtures-ran';
    const storage = this.ctx.storage.kv;
    if (storage.get(key)) return {error: 'already_started'};
    storage.put(key, true);
    try { return await runMigrationFixtures(this.env); }
    catch { return {error: 'fixture_rehearsal_failed'}; }
  }
}
const headers = {
  'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Content-Security-Policy': "object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
};
const json = (body, status = 200) => Response.json(body, {status, headers});
const dataDefaults = () => ({favs: {}, names: {}, reps: [], prefs: {}});
const encoder = new TextEncoder();

async function passwordMatches(input, password) {
  if (typeof input !== 'string' || input.length > 200 || typeof password !== 'string' || password.length < 24) return false;
  const [a, b] = await Promise.all([input, password].map(value =>
    crypto.subtle.digest('SHA-256', encoder.encode(value)).then(hash => new Uint8Array(hash))));
  return a.reduce((difference, value, index) => difference | (value ^ b[index]), 0) === 0;
}

export class PreviewAccounts extends DurableObject {
  async fetch(request) {
    const storage = this.ctx.storage;
    const path = new URL(request.url).pathname;
    const now = Date.now();
    const {email, password, token, data} = await request.json();
    if (path === '/login') {
      if (!/^[a-z0-9._-]{1,48}@carburantradar\.invalid$/.test(email || '') ||
          !await passwordMatches(password, this.env.PREVIEW_LOGIN_PASSWORD)) {
        return json({error: 'Utilise une adresse de test @carburantradar.invalid et le mot de passe de préproduction.'}, 401);
      }
      const session = crypto.randomUUID();
      const account = await storage.transaction(async txn => {
        const key = 'user:' + email;
        const saved = await txn.get(key) || {email, cree: now, data: dataDefaults()};
        const sessions = (saved.sessions || []).filter(item => item.expires > now);
        while (sessions.length >= 5) await txn.delete('session:' + sessions.shift().token);
        saved.sessions = [...sessions, {token: session, expires: now + 86400000}];
        await txn.put(key, saved);
        await txn.put('session:' + session, {email, expires: now + 86400000});
        return saved;
      });
      if (!await storage.getAlarm()) await storage.setAlarm(now + 86400000);
      return json({ok: true, token: session, data: account.data});
    }
    if (path === '/user') return json(await storage.get('user:' + email) || null);
    if (typeof token !== 'string' || !/^[a-f0-9-]{36}$/.test(token)) return json({error: 'Connexion de test requise.'}, 401);
    const key = 'session:' + token;
    const session = await storage.get(key);
    if (!session || session.expires <= now) return json({error: 'Connexion de test requise.'}, 401);
    if (path === '/logout') {
      await storage.transaction(async txn => {
        await txn.delete(key);
        const userKey = 'user:' + session.email;
        const account = await txn.get(userKey);
        if (account?.sessions) {
          account.sessions = account.sessions.filter(item => item.token !== token);
          await txn.put(userKey, account);
        }
      });
      return json({ok: true});
    }
    if (path === '/identity') return json({email: session.email});
    const accountKey = 'user:' + session.email;
    const account = await storage.get(accountKey);
    if (!account) return json({error: 'Compte indisponible.'}, 401);
    if (path === '/save') {
      if (!data || Array.isArray(data) || typeof data !== 'object' || JSON.stringify(data).length > 16000) {
        return json({error: 'Données invalides.'}, 400);
      }
      await storage.put(accountKey, {...account, data});
    }
    return json({ok: true, email: account.email, data: path === '/save' ? data : account.data});
  }

  async alarm() {
    const storage = this.ctx.storage;
    const now = Date.now();
    let startAfter;
    let next;
    for (;;) {
      const sessions = await storage.list({prefix: 'session:', startAfter, limit: 128});
      const expired = [];
      for (const [key, session] of sessions) {
        startAfter = key;
        if (session.expires <= now) expired.push(key);
        else next = Math.min(next ?? Infinity, session.expires);
      }
      if (expired.length) await storage.delete(expired);
      if (sessions.size < 128) break;
    }
    if (next) await storage.setAlarm(next);
  }
}

function tokenFrom(request) { return request.headers.get('Authorization')?.match(/^Bearer (.+)$/)?.[1]; }
const fixtureEmail = /^[a-z0-9._-]{1,48}@carburantradar\.invalid$/;
const secureToken = value => /^[a-f0-9]{64}$/.test(value || '');

export async function servePreview(request, env) {
  const url = new URL(request.url);
  const {pathname} = url;
  if (pathname === '/internal/migration-rehearsal') {
    const token = request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
    if (request.method !== 'POST' || !token || !/^[a-f0-9]{64}$/.test(env.MIGRATION_REHEARSAL_SHA256 || '')) {
      return json({error: 'not_found'}, 404);
    }
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(token)));
    const expected = Uint8Array.from(env.MIGRATION_REHEARSAL_SHA256.match(/../g), byte => parseInt(byte, 16));
    if (digest.reduce((diff, byte, index) => diff | (byte ^ expected[index]), 0)) return json({error: 'not_found'}, 404);
    const result = await env.SECURE_ACCOUNTS.getByName('migration-fixtures').rehearseMigration();
    return json(result, result.error ? 409 : 200);
  }
  const origin = request.headers.get('Origin');
  if (request.method === 'POST' && origin && origin !== url.origin && pathname !== '/plus/stripe/webhook') {
    return json({error: 'Origine non autorisée.'}, 403);
  }
  const call = (path, body) => env.PREVIEW_ACCOUNTS.getByName('test-only').fetch('https://accounts.internal' + path,
    {method: 'POST', body: JSON.stringify(body)});
  if (pathname === '/plus/guest') {
    if (request.method !== 'POST') return json({error: 'method_not_allowed'}, 405);
    if (!env.PLUS_ADMIN_TOKEN || env.PLUS_ADMIN_TOKEN.length < 32) return json({error: 'plus_unavailable'}, 503);
    return json({token: await issueGuest(env.PLUS_ADMIN_TOKEN)}, 201);
  }
  if (pathname.startsWith('/plus/')) {
    const bindings = {
      PLUS_ADMIN_TOKEN: env.PLUS_ADMIN_TOKEN,
      PLUS: {fetch: (input, init) => plus.fetch(new Request(input, init), env)},
      USERS: {async get(key) {
        const email = key.slice(5);
        const response = await (fixtureEmail.test(email) ? call('/user', {email})
          : accountRequest(env, '/user', {email}));
        const account = await response.json();
        return account && JSON.stringify(account);
      }},
    };
    const authenticate = async request => {
      const token = tokenFrom(request);
      if (token?.startsWith('guest.')) return verifyGuest(request.headers.get('Authorization'), env.PLUS_ADMIN_TOKEN);
      const response = await (secureToken(token) ? accountRequest(env, '/identity', {token}) : call('/identity', {token}));
      return (await response.json()).email || null;
    };
    return forwardPlus(request, bindings, headers, authenticate, () => false, true);
  }
  if (['/france/compte', '/france/compte.html', '/france/compte-preprod.js', '/france/compte-preprod.css', '/france/compte-errors.js'].includes(pathname)) {
    // Serve the alias directly so older service workers do not swallow the asset redirect.
    if (pathname === '/france/compte.html') url.pathname = '/france/compte';
    const asset = await env.ASSETS.fetch(pathname === '/france/compte.html' ? new Request(url, request) : request);
    const isolated = new Headers(asset.headers);
    for (const [key, value] of Object.entries(headers)) isolated.set(key, value);
    isolated.set('Referrer-Policy', 'no-referrer');
    isolated.set('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
    return new Response(asset.body, {status: asset.status, headers: isolated});
  }
  if (pathname.startsWith('/account/') || pathname === '/verify-email' || pathname === '/logout-all' ||
      (pathname === '/account' && secureToken(tokenFrom(request)))) {
    return accountGateway(request, env) ?? json({error: 'Page introuvable.'}, 404);
  }
  if (['/login', '/register', '/logout', '/account'].includes(pathname)) {
    const method = request.method;
    if (method === 'GET' && pathname === '/account') return call('/account', {token: tokenFrom(request)});
    if (method !== 'POST') return json({error: 'Méthode invalide.'}, 405);
    const body = await readAccountBody(request.clone());
    if (!body || Array.isArray(body) || typeof body !== 'object') return json({error: 'Requête invalide.'}, 400);
    if (pathname === '/login' || pathname === '/register') {
      const email = typeof body.email === 'string' ? body.email.toLowerCase().trim() : '';
      if (!fixtureEmail.test(email)) {
        if (pathname === '/register' && !allowedTestRecipient(env, email)) return json({verificationRequired: true}, 202);
        if (pathname === '/login' && !allowedTestRecipient(env, email)) return json({error: 'Identifiants invalides.'}, 401);
        return accountGateway(request, env);
      }
      return call('/login', {email, password: body.password});
    }
    if (pathname === '/logout' && secureToken(body.token || tokenFrom(request))) return accountGateway(request, env);
    if (pathname === '/logout') return call('/logout', {token: body.token});
    return call('/save', {token: tokenFrom(request), data: body.data});
  }
  if (pathname === '/' && url.searchParams.has('lat') && url.searchParams.has('lon')) {
    const lat = Number(url.searchParams.get('lat'));
    const lon = Number(url.searchParams.get('lon'));
    const dist = Number(url.searchParams.get('dist') ?? 5);
    if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lon) || Math.abs(lon) > 180 ||
        !Number.isFinite(dist) || dist <= 0 || dist > 200) return json({error: 'Coordonnées invalides.'}, 400);
    try { return json({results: await nearby({lat, lon}, dist)}); }
    catch { return json({error: 'Source de prix indisponible.'}, 503); }
  }
  if (pathname === '/') return Response.redirect(new URL('/france/', url), 302);
  const asset = await env.ASSETS.fetch(request);
  const response = new Response(asset.body, asset);
  for (const [name, value] of Object.entries(headers)) {
    if (name !== 'Cache-Control') response.headers.set(name, value);
  }
  return response;
}

async function readAccountBody(request) {
  if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json' || !request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let body = '';
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > 20000) {
      // Canceling just one branch of a cloned request does not settle until the other is released.
      void reader.cancel().catch(() => {});
      return null;
    }
    body += decoder.decode(value, {stream: true});
  }
  try { return JSON.parse(body + decoder.decode()); }
  catch { return null; }
}

export default {fetch: servePreview};
