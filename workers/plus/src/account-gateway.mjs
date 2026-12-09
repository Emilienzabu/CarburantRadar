import {accountIdentity} from './proxy.mjs';

const publicRoutes = new Set(['/register', '/verify-email', '/login', '/logout', '/logout-all', '/account', '/account/delete',
  '/account/recover', '/account/reset', '/account/confirm-delete', '/account/adopt-profile']);
const origins = new Set(['https://carburantradar.fr', 'https://www.carburantradar.fr']);
const headers = {'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', Vary: 'Origin',
  'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; base-uri 'none'; frame-ancestors 'none'"};

export function accountGateway(request, env, allowedOrigin) {
  const url = new URL(request.url);
  if (!publicRoutes.has(url.pathname)) return null;
  return serveAccount(request, env, url, allowedOrigin);
}

async function serveAccount(request, env, url, allowedOrigin) {
  const origin = request.headers.get('Origin');
  const responseHeaders = new Headers(headers);
  const fail = (error, status) => Response.json({error}, {status, headers: responseHeaders});
  if (origin && origin !== url.origin && !(allowedOrigin ? origin === allowedOrigin : origins.has(origin))) {
    return fail('origin_forbidden', 403);
  }
  if (origin) responseHeaders.set('Access-Control-Allow-Origin', origin);
  if (request.method === 'OPTIONS') {
    responseHeaders.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    responseHeaders.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    return new Response(null, {status: 204, headers: responseHeaders});
  }
  const token = request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  let data = {};
  let path = url.pathname;
  if (request.method === 'GET' && path === '/account') data = {token, country: url.searchParams.get('country') ?? undefined};
  else if (request.method === 'POST') {
    if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') return fail('invalid_request', 415);
    const reader = request.body?.getReader();
    if (!reader) return fail('invalid_request', 400);
    const decoder = new TextDecoder();
    let body = '';
    let bytes = 0;
    for (;;) {
      const {value, done} = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 20000) {
        void reader.cancel().catch(() => {});
        return fail('invalid_request', 413);
      }
      body += decoder.decode(value, {stream: true});
    }
    try { data = JSON.parse(body + decoder.decode()); }
    catch { return fail('invalid_request', 400); }
    if (!data || Array.isArray(data) || typeof data !== 'object') return fail('invalid_request', 400);
    data.ip = request.headers.get('CF-Connecting-IP');
    // The existing client sends its own token in the logout body.
    data.token = token ?? (path === '/logout' ? data.token : null);
    if (path === '/account') path = '/save';
  } else return fail('method_not_allowed', 405);
  if (path === '/verify-email') path = '/verify';
  if (path === '/account/delete') path = '/delete';
  if (['/account/recover', '/account/reset', '/account/confirm-delete', '/account/adopt-profile'].includes(path)) path = path.slice('/account'.length);
  const result = await accountRequest(env, path, data);
  return new Response(result.body, {status: result.status, headers: responseHeadersWithJson(responseHeaders)});
}

function responseHeadersWithJson(headers) {
  headers.set('Content-Type', 'application/json');
  return headers;
}

export function accountRequest(env, path, data) {
  if (!env.SECURE_ACCOUNTS) return Response.json({error: 'account_unavailable'}, {status: 503});
  return env.SECURE_ACCOUNTS.getByName('accounts').fetch('https://accounts.internal' + path, {
    method: 'POST', body: JSON.stringify(data),
  });
}

export async function erasePlus(plus, secret, email, created) {
  if (!plus || typeof secret !== 'string' || secret.length < 32) throw new Error('Plus erasure unavailable');
  const result = await plus.fetch('https://plus.internal/erase', {
    method: 'POST', headers: {Authorization: 'Bearer ' + secret},
    body: JSON.stringify({account: await accountIdentity(email, created)}),
  });
  if (!result.ok) {
    const details = await result.json().catch(() => null);
    throw Object.assign(new Error('Plus erasure failed'), {status: result.status, code: details?.error});
  }
}
