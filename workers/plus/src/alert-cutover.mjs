import {alertDeliveryEnabled} from './alert-delivery-mode.mjs';
import {deliverExtraAlerts, scheduledAlertPages} from './scheduled-alerts.mjs';
import {sendNotification} from './web-push.mjs';

export async function runCutoverAlerts(event, env, ctx, legacyScheduled, {
  loadPages = scheduledAlertPages,
  deliver = deliverExtraAlerts,
} = {}) {
  const subscriptions = env.LEGACY_SUBS;
  const runLegacy = () => legacyScheduled(event, {...env, SUBS: subscriptions}, ctx);
  if (env.REHEARSAL_FIXTURE_ONLY === '1') return;
  if (!alertDeliveryEnabled(env) || !env.PLUS || !env.PLUS_ADMIN_TOKEN ||
      !env.VAPID_PRIVATE_KEY || !env.VAPID_PUBLIC_KEY || !env.MIGRATION_REGISTRY) return runLegacy();

  // Take a single snapshot. Alerts activated during this cron can join the next one.
  const pages = [];
  const transferred = new Set();
  try {
    for await (const page of loadPages(env)) {
      pages.push(page.filter(alert => alertDeliveryEnabled(env, alert.country || 'france')));
    }
    const active = new Set(pages.flat().map(alert => alert.account + ':' + alert.id));
    if (active.size) {
      const inventory = await subscriptions.list();
      if (!inventory.list_complete) throw new Error('Incomplete legacy alert inventory');
      const registry = env.MIGRATION_REGISTRY.getByName('independent-registry');
      for (const key of inventory.keys) {
        const owner = await registry.alertTransfer(key.name);
        if (owner && active.has(owner.account + ':' + owner.id)) transferred.add(key.name);
      }
    }
  } catch {
    // When ownership or availability cannot be established, the legacy job keeps priority.
    return runLegacy();
  }

  const legacyView = {
    async list(options) {
      const page = await subscriptions.list(options);
      return {...page, keys: page.keys.filter(key => !transferred.has(key.name))};
    },
    get: (...args) => subscriptions.get(...args),
    put: (...args) => subscriptions.put(...args),
    delete: (...args) => subscriptions.delete(...args),
  };
  await legacyScheduled(event, {...env, SUBS: legacyView}, ctx);
  await deliver(env, sendNotification, undefined, pages);
}
