import {sendProductionBrevo, verifyBrevoSender} from './brevo.mjs';

export default {
  async fetch(request, env) {
    if (request.url === 'https://mail.internal/check' && request.method === 'GET') {
      const headers = {'Cache-Control': 'no-store'};
      try {
        const result = await verifyBrevoSender(env);
        return Response.json({...result, live: env.ACCOUNT_MAIL_LIVE === '1'},
          {headers, status: result.senderVerified ? 200 : 503});
      } catch {
        return Response.json({error: 'mail_unavailable'}, {headers, status: 503});
      }
    }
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
