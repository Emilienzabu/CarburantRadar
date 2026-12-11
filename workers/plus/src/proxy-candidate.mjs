import {DurableObject, WorkerEntrypoint} from 'cloudflare:workers';
import {Accounts} from './accounts.mjs';
import {LegacyRegistry} from './legacy-registry.mjs';
import {erasePlus} from './account-gateway.mjs';
import {accountIdentity} from './proxy.mjs';
import {migrationProxyFetch} from './migration-proxy.mjs';
import {deliverExtraAlerts} from './scheduled-alerts.mjs';
import {sendNotification} from './web-push.mjs';

// Bind this named entrypoint from a private operator Worker.
export class MigrationInventory extends WorkerEntrypoint {
  async step() {
    const registry = this.env.MIGRATION_REGISTRY.getByName('independent-registry');
    return {complete: await registry.inventoryStep()};
  }
}

// Recovery reviews are only accessible through a private service binding.
export class MigrationReviews extends WorkerEntrypoint {
  resolveReview(email, reference, decision) {
    return this.env.MIGRATION_REGISTRY.getByName('independent-registry').resolveReview(email, reference, decision);
  }
  issueClaim(email, proof) {
    return this.env.MIGRATION_REGISTRY.getByName('independent-registry').issueClaim(email, proof);
  }
}

// Dedicated binding, never returned from a public route. Production
// resource IDs are deliberately absent from this candidate.
export class MigrationRegistry extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.registry = new LegacyRegistry(ctx.storage, {
      users: env.LEGACY_USERS, subscriptions: env.LEGACY_SUBS, stats: env.DB_STATS,
      secret: env.MIGRATION_REGISTRY_SECRET,
      adminActivity: env.ADMIN_ACTIVITY === '1',
      adminActivityHistory: env.ADMIN_ACTIVITY_HISTORY === '1',
    });
  }
  issueClaim(email, evidence) { return this.registry.issueClaim(email, evidence); }
  requestReview(email, kind, parent) { return this.registry.requestReview(email, kind, parent); }
  resolveReview(email, id, decision) { return this.registry.resolveReview(email, id, decision); }
  inventoryStep() { return this.registry.inventoryStep(); }
  inventoryReady() { return this.registry.inventoryReady(); }
  adminLegacyAccounts(cursor) { return this.registry.adminLegacyAccounts(cursor); }
  signupAllowed(email) { return this.registry.signupAllowed(email); }
  claim(email, token) {
    return this.registry.claim(email, token, (email, record, fingerprint) =>
      this.env.SECURE_ACCOUNTS.getByName('accounts').importApproved(email, record, fingerprint));
  }
  hasAccount(email) { return this.registry.hasAccount(email); }
  hasAccountIdentity(id) { return this.registry.hasAccountIdentity(id); }
  hasPushKey(key) { return this.registry.hasPushKey(key); }
  alertTransfer(key) { return this.registry.alertTransfer(key); }
  reserveRestoreTargets(ids) { return this.registry.reserveRestoreTargets(ids); }
  limit(bucket, value, max, interval) { return this.registry.limit(bucket, value, max, interval); }
  dailyUid(uid, day) { return this.registry.dailyUid(uid, day); }
  async approvePush(email, created, key, evidence) {
    const verified = await this.env.SECURE_ACCOUNTS.getByName('accounts').verifiedAccount(email, created);
    if (!verified || !await this.registry.approvePush(email, created, key, evidence)) return false;
    const alert = await this.registry.verifiedAlert(email, created, key);
    if (!alert) return false;
    const result = await this.plusMigration('/migration/alert', alert);
    return result.imported === true;
  }
  managePush(identity, key, names) {
    return this.registry.managePush(identity, key, names, (account, id) =>
      this.plusMigration('/migration/alert/remove', {account, id}));
  }
  async plusMigration(path, data) {
    const secret = this.env.PLUS_ADMIN_TOKEN;
    if (!secret || secret.length < 32 || !this.env.PLUS) throw new Error('Migration unavailable');
    const response = await this.env.PLUS.fetch('https://plus.internal' + path, {
      method: 'POST', headers: {Authorization: 'Bearer ' + secret}, body: JSON.stringify(data),
    });
    if (!response.ok) throw new Error('Migration unavailable');
    return response.json();
  }
  eraseStep(email, created) { return this.registry.eraseStep(email, created); }
}

export class MigrationSecureAccounts extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    const registry = () => env.MIGRATION_REGISTRY.getByName('independent-registry');
    const send = async (email, kind, code) => {
      if (env.REHEARSAL_FIXTURE_ONLY === '1' && !/^[^@]+@example\.invalid$/.test(email)) throw new Error('Fixture only');
      if (!env.VERIFICATION_MAIL || !this.accounts.limit('mail:daily', Date.now(), 25, 86400000)) {
        throw new Error('Mail unavailable');
      }
      const response = await env.VERIFICATION_MAIL.fetch('https://mail.internal/send', {
        method: 'POST', body: JSON.stringify({email, kind, code}),
      });
      if (!response.ok) throw new Error('Mail unavailable');
    };
    this.accounts = new Accounts(ctx.storage, {
      scopedProfiles: true,
      deliver: (email, code, kind) => send(email, kind, code),
      notify: (email, kind) => send(email, kind),
      isErased: async (email, created) => registry().hasAccountIdentity(await accountIdentity(email, created)),
      erase: async (email, created) => {
        // Billing must be checked before irreversible erasure. Rehearsal binds
        // a dedicated ledger with no real Stripe or notification access.
        await erasePlus(env.PLUS, env.PLUS_ADMIN_TOKEN, email, created);
        if (!await registry().eraseStep(email, created)) throw new Error('Erasure requires another private step');
      },
    });
  }
  fetch(request) { return this.accounts.fetch(request); }
  adminAccounts(cursor) { return this.accounts.adminAccounts(cursor); }
  importApproved(email, record, fingerprint) {
    // Only the private registry binding can initiate a claim in this Worker.
    return this.accounts.importVerifiedLegacyAccount(email, record, fingerprint);
  }
  verifiedAccount(email, created) {
    return !!this.accounts.row('SELECT 1 FROM account WHERE email = ? AND created = ? AND password IS NOT NULL AND deleting = 0', email, created);
  }
  async resumeDeletion(email, created) {
    const response = await this.accounts.resumeDeletion(email, created);
    return {status: response.status, ...await response.json()};
  }
}

export default {
  fetch: migrationProxyFetch,
  scheduled(_event, env, ctx) {
    if (env.REHEARSAL_FIXTURE_ONLY === '1' || !env.VAPID_PRIVATE_KEY || !env.VAPID_PUBLIC_KEY) return;
    ctx.waitUntil(deliverExtraAlerts(env, sendNotification));
  },
};
