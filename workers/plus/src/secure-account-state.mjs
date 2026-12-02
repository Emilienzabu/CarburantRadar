import {DurableObject} from 'cloudflare:workers';
import {Accounts} from './accounts.mjs';
import {erasePlus} from './account-gateway.mjs';

// Generic account service. For the planned historical cutover, use the
// additional reservation, proof and independent erasure guards in
// proxy-candidate.mjs instead of binding this older helper directly.
export class SecureAccounts extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.accounts = new Accounts(ctx.storage, {
      deliver: env.VERIFICATION_MAIL && (async (email, code, kind) => {
        const result = await env.VERIFICATION_MAIL.fetch('https://mail.internal/send', {
          method: 'POST', body: JSON.stringify({email, code, kind}),
        });
        if (!result.ok) throw new Error('Verification delivery failed');
      }),
      erase: env.ACCOUNT_ERASURE && (async (email, created) => {
        await erasePlus(env.PLUS, env.PLUS_ADMIN_TOKEN, email, created);
        const result = await env.ACCOUNT_ERASURE.fetch('https://privacy.internal/erase', {
          method: 'POST', body: JSON.stringify({email, created}),
        });
        if (!result.ok) throw new Error('Associated data erasure failed');
      }),
    });
  }

  fetch(request) { return this.accounts.fetch(request); }

  // Internal RPC only. Never expose through the HTTP gateway.
  importVerifiedLegacyAccount(email, record) {
    return this.accounts.importVerifiedLegacyAccount(email, record);
  }

  async resumeDeletion(email, created) {
    const response = await this.accounts.resumeDeletion(email, created);
    return {status: response.status, ...await response.json()};
  }
}
