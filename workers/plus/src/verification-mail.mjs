import {sendProductionBrevo} from './brevo.mjs';

export default {
  async fetch(request, env) {
    if (request.url !== 'https://mail.internal/send' || request.method !== 'POST') {
      return new Response(null, {status: 404});
    }
    const data = await request.json().catch(() => null);
    if (!data || typeof data.kind !== 'string') return new Response(null, {status: 400});
    try {
      await sendProductionBrevo(env, data.email, data.kind, data.code);
      return new Response(null, {status: 204});
    } catch {
      return new Response(null, {status: 503});
    }
  },
};
