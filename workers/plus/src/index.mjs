import { DurableObject } from 'cloudflare:workers';
import { PlusLedger } from './ledger.mjs';
import { handleRequest } from './http.mjs';
import { verifyBillingPrices } from './billing.mjs';

export class PlusState extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ledger = new PlusLedger(ctx.storage.sql, callback => ctx.storage.transactionSync(callback), 10);
  }

  get preview() { return false; }

  fetch(request) {
    const env = {
      ...this.env,
      PLUS_RADAR_PREVIEW: this.env.PLUS_RADAR_PREVIEW ?? (this.preview ? '0' : '1'),
      PLUS_TRIP_PREVIEW: this.env.PLUS_TRIP_PREVIEW ?? (this.preview ? '0' : '1'),
    };
    if (new URL(request.url).pathname === '/internal/credit-tools-ready') {
      const headers = {'Cache-Control': 'no-store'};
      if (request.method !== 'GET') return Response.json({ready: false}, {status: 405, headers});
      const ready = env.PLUS_RADAR_PREVIEW === '1' && env.PLUS_TRIP_PREVIEW === '1';
      return Response.json({ready}, {status: ready ? 200 : 503, headers});
    }
    return handleRequest(request, this.ledger, env.PLUS_ADMIN_TOKEN, Date.now(), env, Date.now, this.preview);
  }
}

export default {
  async fetch(request, env) {
    // Ce Worker n’a pas d’URL publique. L’identité arrive du service de connexion.
    if (new URL(request.url).pathname === '/internal/billing-prices') {
      const headers = {'Cache-Control': 'no-store'};
      if (request.method !== 'GET') return new Response(null, {status: 405, headers});
      try {
        return Response.json(await verifyBillingPrices(env), {headers});
      } catch {
        return Response.json({error: 'billing_unavailable'}, {status: 503, headers});
      }
    }
    return env.PLUS_STATE.getByName('credits-and-gifts').fetch(request);
  },
};
