import {accountGateway, accountRequest} from './account-gateway.mjs';
import {forwardPlus} from './proxy.mjs';

// Wrap the supplied legacy Worker in an isolated rehearsal environment.
// The original account routes cannot fall through when secure storage is unavailable.
export function legacyProxyAdapter(worker, {isAdmin, allowedOrigin}) {
  return {
    fetch(request, env, ctx) {
      const {pathname} = new URL(request.url);
      if (pathname.startsWith('/plus/')) {
        const origin = request.headers.get('Origin');
        const headers = {'Vary': 'Origin'};
        if (origin && origin !== allowedOrigin) return new Response(null, {status: 403});
        if (origin) headers['Access-Control-Allow-Origin'] = origin;
        if (request.method === 'OPTIONS') return new Response(null, {status: 204, headers: {
          ...headers, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Key',
        }});
        return forwardPlus(request, {
          ...env,
          USERS: {async get(key) {
            const result = await accountRequest(env, '/user', {email: key.slice(5)});
            const profile = result.ok ? await result.json() : null;
            return profile ? JSON.stringify(profile) : null;
          }},
        }, headers, async request => {
          const token = request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
          if (!token) return null;
          const result = await accountRequest(env, '/identity', {token});
          return result.ok ? (await result.json()).email : null;
        }, isAdmin);
      }
      const account = accountGateway(request, env, allowedOrigin);
      if (account) return account;
      // Rehearsal has no legacy alert, tracking or administration write surface.
      if (request.method === 'GET' && ['/', '/es', '/it'].includes(pathname)) return worker.fetch(request, env, ctx);
      return new Response(null, {status: 404});
    },
  };
}
