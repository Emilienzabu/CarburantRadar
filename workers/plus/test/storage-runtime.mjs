import {DurableObject} from 'cloudflare:workers';
import {PlusLedger} from '../src/ledger.mjs';
import {nearby} from '../src/advanced.mjs';
import {Accounts} from '../src/accounts.mjs';
import {servePreview} from '../src/preprod.mjs';

export class StorageCheck extends DurableObject {
  async fetch(request) {
    if (new URL(request.url).pathname === '/account-flow') return this.accountFlow();
    const storage = this.ctx.storage;
    const sql = storage.sql;
    sql.exec(`CREATE TABLE IF NOT EXISTS stripe_event (id TEXT PRIMARY KEY NOT NULL, received INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS stripe_event_received ON stripe_event(received)`);
    const now = Date.now();
    const event = 'evt_' + crypto.randomUUID();
    const {rowsWritten} = sql.exec('INSERT OR IGNORE INTO stripe_event (id, received) VALUES (?, ?)', event, now);
    const ledger = new PlusLedger(sql, change => storage.transactionSync(change));
    const account = 'runtime-fixture';
    const id = 'sub_Runtime';
    const before = ledger.hasStripeEvent(event);
    ledger.saveStripeSubscription(id, account, {status: 'active', plan: 'month', periodEnd: now + 86400000,
      until: now + 86400000, cancelAtPeriodEnd: false}, event, now);
    return Response.json({rowsWritten, before, after: ledger.hasStripeEvent(event),
      active: ledger.status(account, now).plus.active, plan: ledger.billingDetails(account)?.plan});
  }

  async accountFlow() {
    const mail = new Map();
    const accounts = new Accounts(this.ctx.storage, {deliver: async (email, code, kind) => {
      mail.set(email + ':' + kind, code);
    }});
    const env = {
      BREVO_TEST_RECIPIENTS: 'contact@carburantradar.fr,carburantradar@gmail.com',
      SECURE_ACCOUNTS: {getByName(name) {
        if (name !== 'accounts') throw new Error('Unexpected account storage');
        return {fetch: (url, options) => accounts.fetch(new Request(url, options))};
      }},
    };
    const call = (path, data) => servePreview(new Request('https://preview.example.test' + path, {
      method: 'POST', headers: {'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.8'},
      body: JSON.stringify(data),
    }), env);
    const results = [];
    for (const email of env.BREVO_TEST_RECIPIENTS.split(',')) {
      const register = await call('/register', {email});
      const verified = await call('/verify-email', {email, code: mail.get(email + ':verify'), password: 'fixture-first-password', data: {}});
      const resetResults = [];
      for (const password of ['fixture-second-password', 'fixture-last-password']) {
        const recover = await call('/account/recover', {email});
        const reset = await call('/account/reset', {code: mail.get(email + ':reset'), password});
        const login = await call('/login', {email, password});
        const body = await login.json();
        resetResults.push([recover.status, reset.status, login.status, body.ok === true && /^[a-f0-9]{64}$/.test(body.token || '')]);
      }
      results.push({registration: register.status, verification: verified.status, resets: resetResults});
    }
    return Response.json(results);
  }
}

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname === '/stations') {
      const stations = await nearby({lat: 48.8566, lon: 2.3522}, 5, (url, options) => {
        const outgoing = new Request(url, options);
        if (outgoing.redirect !== 'manual') throw new Error('Redirections externes interdites.');
        return Response.json({results: [{id: 94160001}]});
      });
      return Response.json({stations});
    }
    return env.STORAGE_CHECK.getByName('case').fetch(request);
  },
};
