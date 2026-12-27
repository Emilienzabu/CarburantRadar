import {guestAccount} from './guest-credits.mjs';
import {contestAdminRoutes} from './contest.mjs';

const operationRoutes = new Set(['/trip', '/trip/complete', '/alerts/add', '/alerts/edit', '/alerts/renew', '/alerts/toggle', '/alerts/remove']);
const routes = new Set(['/contest/status', '/contest/register', '/contest/enter', '/status', '/claim', '/preview', '/redeem', '/issue', '/gifts', '/gifts/delete', '/gifts/uses', '/checkout', '/portal',
  '/stripe/webhook', '/radar', '/analysis', '/trip/available', '/simulation/start', '/simulation/finish', ...operationRoutes, ...contestAdminRoutes]);

export async function accountIdentity(email, created) {
  const key = new TextEncoder().encode(JSON.stringify([email.trim().toLowerCase(), created]));
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', key));
  return Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function forwardPlus(request, env, headers, authenticate, isAdmin, preview = false) {
  const action = new URL(request.url).pathname.slice('/plus'.length);
  const responseHeaders = {...headers, 'Cache-Control': 'no-store'};
  const fail = (error, status) => Response.json({error}, {status, headers: responseHeaders});
  if (!routes.has(action) || (!preview && action.startsWith('/simulation/'))) return fail('not_found', 404);
  if (request.method !== 'POST') return fail('method_not_allowed', 405);
  if (!env.PLUS) return fail('plus_unavailable', 503);
  const forwardedHeaders = {'Content-Type': 'application/json'};
  let payload = {};
  if (action === '/stripe/webhook') {
    const signature = request.headers.get('Stripe-Signature');
    if (!signature) return fail('stripe_signature_invalid', 400);
    forwardedHeaders['Stripe-Signature'] = signature;
    const maxWebhookBytes = 1024 * 1024;
    if (!request.body) return fail('stripe_signature_invalid', 400);
    let bytes = 0;
    const boundedBody = request.body.pipeThrough(new TransformStream({
      transform(chunk, controller) {
        bytes += chunk.byteLength;
        if (bytes > maxWebhookBytes) throw new RangeError('Stripe webhook too large');
        controller.enqueue(chunk);
      },
    }));
    try {
      payload = await new Response(boundedBody).arrayBuffer();
    } catch {
      return fail('stripe_body_invalid', bytes > maxWebhookBytes ? 413 : 400);
    }
  } else if (contestAdminRoutes.has(action) || ['/issue', '/gifts', '/gifts/delete', '/gifts/uses'].includes(action)) {
    if (!await isAdmin(request, env)) return fail('admin_required', 403);
    if (!env.PLUS_ADMIN_TOKEN) return fail('plus_unavailable', 503);
    forwardedHeaders.authorization = 'Bearer ' + env.PLUS_ADMIN_TOKEN;
    payload = await request.json().catch(() => null);
    if (!payload || Array.isArray(payload) || typeof payload !== 'object') return fail('invalid_request', 400);
  } else if (action === '/contest/enter') {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body) || JSON.stringify(body).length > 1500) {
      return fail('contest_invalid', 400);
    }
    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    payload = {email: body.email, name: body.name, instagram: body.instagram, follows: body.follows,
      rateKey: await accountIdentity('contest:' + ip, 0)};
  } else if (action !== '/contest/status') {
    const authorization = request.headers.get('Authorization');
    const guest = authorization?.startsWith('Bearer guest.') ? await guestAccount(authorization, env.PLUS_ADMIN_TOKEN) : null;
    if (guest && !['/status','/claim','/radar','/trip','/trip/available','/trip/complete'].includes(action)) return fail('account_required', 401);
    const identity = guest ? null : await authenticate(request, env);
    const email = typeof identity === 'string' ? identity : identity?.email;
    if (!guest && (typeof email !== 'string' || !email)) return fail('account_required', 401);
    // The integrated secure proxy provides a single authenticated identity,
    // avoiding a second lookup that might see a re-created account.
    let created;
    if (guest) created = null;
    else if (typeof identity === 'object') {
      if (!Number.isSafeInteger(identity.created) || identity.created <= 0) return fail('account_required', 401);
      created = identity.created;
    } else {
      const raw = await env.USERS.get('user:' + email.trim().toLowerCase());
      if (!raw) return fail('account_required', 401);
      const account = JSON.parse(raw);
      created = Number.isSafeInteger(account.cree) && account.cree > 0 ? account.cree : null;
    }
    payload = {account: guest || await accountIdentity(email, created), created};
    if (action === '/contest/register') {
      const body = await request.json().catch(() => null);
      if (typeof body?.email !== 'string' || body.email.trim().toLowerCase() !== email.trim().toLowerCase()) {
        return fail('contest_email_mismatch', 400);
      }
      Object.assign(payload, {email, name: body.name, instagram: body.instagram, follows: body.follows});
    }
    if (action === '/status') {
      const body = await request.json().catch(() => null);
      payload.refresh = body?.refresh === true;
    }
    if (action === '/preview' || action === '/redeem') {
      const body = await request.json().catch(() => null);
      if (typeof body?.code !== 'string' || body.code.length > 64) return fail('code_invalid', 400);
      payload.code = body.code;
      if (action === '/redeem') payload.email = email;
    }
    if (action === '/checkout') {
      const body = await request.json().catch(() => null);
      if (body?.plan !== 'month' && body?.plan !== 'year') return fail('plan_invalid', 400);
      payload.plan = body.plan;
    }
    if (action === '/radar') {
      const body = await request.json().catch(() => null);
      const params = body?.params;
      if (!params || JSON.stringify(params).length > 256) return fail('radar_input_invalid', 400);
      payload.params = params;
      payload.activate = body.activate === true;
    }
    if (operationRoutes.has(action) || ['/analysis', '/trip/available', '/simulation/finish'].includes(action)) {
      const body = await request.json().catch(() => null);
      if (operationRoutes.has(action) || action === '/simulation/finish') {
        if (typeof body?.id !== 'string' || body.id.length !== 36) return fail('operation_invalid', 400);
        payload.id = body.id;
      }
      if (action === '/trip' || action === '/trip/complete' || action === '/trip/available' || action === '/analysis') {
        payload.confirm = body?.confirm === true;
        const params = body?.params;
        if (!params || JSON.stringify(params).length > 512) return fail('advanced_input_invalid', 400);
        payload.params = params;
        if (action === '/trip/complete') {
          if (!body.comparison || JSON.stringify(body.comparison).length > 1800) return fail('advanced_input_invalid',400);
          payload.comparison = body.comparison;
        }
      }
      if (action === '/alerts/add') payload.confirm = body.confirm === true;
      if (action === '/alerts/add' || action === '/alerts/edit') {
        const settings = body.settings;
        if (!settings || Array.isArray(settings) || typeof settings !== 'object' || JSON.stringify(settings).length > 3000) {
          return fail('extra_alert_invalid', 400);
        }
        payload.settings = settings;
      }
      if (action === '/alerts/renew' || action === '/alerts/toggle') {
        if (body.sub && JSON.stringify(body.sub).length > 2500) return fail('extra_alert_invalid', 400);
        payload.sub = body.sub;
      }
      if (action === '/alerts/toggle') payload.active = body.active;
    }
  }
  try {
    const result = await env.PLUS.fetch('https://plus.internal' + action, {
      method: 'POST', headers: forwardedHeaders, body: action === '/stripe/webhook' ? payload : JSON.stringify(payload),
    });
    if (result.status >= 500 && !['/analysis', '/trip', '/trip/complete', '/radar'].includes(action)) return fail('plus_unavailable', 503);
    return new Response(result.body, {status: result.status, headers: responseHeaders});
  } catch {
    return fail('plus_unavailable', 503);
  }
}
