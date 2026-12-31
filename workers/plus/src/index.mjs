import {closeContest} from './contest-auto.mjs';
import { DurableObject } from 'cloudflare:workers';
import { PlusLedger } from './ledger.mjs';
import { handleRequest } from './http.mjs';
import { verifyBillingPrices } from './billing.mjs';

export class PlusState extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ledger = new PlusLedger(ctx.storage.sql, callback => ctx.storage.transactionSync(callback), 10, {freeAccess: true});
  }

  async processContest() {
    if (this.preview) return 'disabled';
    return closeContest(this.ledger, this.env);
  }

  get preview() { return false; }

  fetch(request) {
    return handleRequest(request, this.ledger, this.env.PLUS_ADMIN_TOKEN, Date.now(), this.env, Date.now, this.preview);
  }
}

export default {
  async scheduled(event, env) {
    if (!env.CONTEST_AUTO_EDITION) return;
    try {
      const state = await env.PLUS_STATE.getByName('credits-and-gifts').processContest();
      console.log('contest', state);
    } catch {
      throw new Error('contest_processing_failed');
    }
  },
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
