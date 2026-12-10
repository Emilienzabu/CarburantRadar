import { LedgerError } from './ledger.mjs';

const api = 'https://api.stripe.com/v1';
const encoder = new TextEncoder();
const subscriptionEvents = new Set([
  'customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted',
]);
const invoiceEvents = new Set(['invoice.paid', 'invoice.payment_failed']);
const subscriptionId = /^sub_[a-zA-Z0-9]+$/;
const closedStatuses = new Set(['canceled', 'incomplete_expired', 'incomplete']);

function configuredPrices(env) {
  return {month: env.STRIPE_MONTHLY_PRICE, year: env.STRIPE_YEARLY_PRICE};
}

export function billingMode(env) {
  const test = env.PLUS_BILLING_TEST === '1';
  const live = env.PLUS_BILLING_LIVE === '1';
  if (test === live) return null;
  const keyMode = /^(?:sk|rk)_(live|test)_/.exec(env.STRIPE_SECRET_KEY || '')?.[1];
  if (keyMode !== (live ? 'live' : 'test')) return null;
  const returnUrl = URL.canParse(env.STRIPE_RETURN_URL) ? new URL(env.STRIPE_RETURN_URL) : null;
  if (/^whsec_/.test(env.STRIPE_WEBHOOK_SECRET || '') &&
    /^price_[a-zA-Z0-9]+$/.test(env.STRIPE_MONTHLY_PRICE || '') &&
    /^price_[a-zA-Z0-9]+$/.test(env.STRIPE_YEARLY_PRICE || '') &&
    env.STRIPE_MONTHLY_PRICE !== env.STRIPE_YEARLY_PRICE &&
    returnUrl?.protocol === 'https:' && !returnUrl.username && !returnUrl.password &&
    !returnUrl.search && !returnUrl.hash) return live ? 'live' : 'test';
  return null;
}

export function billingAmounts(mode) {
  return mode === 'live' ? {month: 99, year: 999} : {month: 100, year: 1000};
}

export function billingReady(env) {
  return billingMode(env) !== null;
}

export function checkoutEnabled(env, mode = billingMode(env)) {
  return mode === 'test' || (mode === 'live' && env.PLUS_CHECKOUT_LIVE === '1');
}

async function stripe(method, path, env, fields, key) {
  const headers = {authorization: 'Bearer ' + env.STRIPE_SECRET_KEY, 'Stripe-Version': '2025-04-30.basil'};
  if (key) headers['Idempotency-Key'] = key;
  const response = await fetch(api + path, {
    method, headers, body: fields ? new URLSearchParams(fields) : undefined,
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new LedgerError('billing_unavailable', 503);
  return response.json();
}

async function validatePrice(env, mode, plan) {
  const id = configuredPrices(env)[plan];
  const price = await stripe('GET', '/prices/' + id, env);
  if (price.livemode !== (mode === 'live') || price.currency !== 'eur' || price.unit_amount !== billingAmounts(mode)[plan] ||
      price.recurring?.interval !== plan || price.recurring.interval_count !== 1 || !price.active) {
    throw new LedgerError('billing_unavailable', 503);
  }
  return price.unit_amount;
}

export async function verifyBillingPrices(env) {
  const mode = billingMode(env);
  if (!mode) throw new LedgerError('billing_unavailable', 503);
  const [month, year] = await Promise.all(['month', 'year'].map(plan => validatePrice(env, mode, plan)));
  return {mode, currency: 'eur', amounts: {month, year}, checkoutEnabled: checkoutEnabled(env, mode)};
}

export async function beginCheckout(ledger, env, account, plan, now, created) {
  return ledger.withCheckoutLock(account, () => createCheckout(ledger, env, account, plan, now, created));
}

async function createCheckout(ledger, env, account, plan, now, created) {
  const mode = billingMode(env);
  if (!checkoutEnabled(env, mode)) throw new LedgerError('billing_unavailable', 503);
  const prices = configuredPrices(env);
  if (plan !== 'month' && plan !== 'year') throw new LedgerError('plan_invalid');
  if (ledger.status(account, now, created).plus.active) {
    throw new LedgerError('plus_already_active', 409);
  }
  await validatePrice(env, mode, plan);

  const stripeCustomer = ledger.customer(account) || (await stripe('POST', '/customers', env,
    {'metadata[carburantradar_account]': account}, 'plus-customer-' + account)).id;
  const customer = ledger.saveCustomer(account, stripeCustomer);
  const existing = await findCustomerSubscription(customer, env, account, ledger);
  if (existing && !closedStatuses.has(existing.status)) {
    await readAndSaveSubscription(ledger, env, existing.id, now);
    throw new LedgerError(ledger.status(account, now, created).plus.active ? 'plus_already_active' : 'stripe_subscription_pending', 409);
  }
  const attempt = ledger.checkoutAttempt(account, plan, now);
  const session = await stripe('POST', '/checkout/sessions', env, {
    mode: 'subscription',
    customer,
    client_reference_id: account,
    ...(attempt.key.startsWith('v2-') ? {'metadata[carburantradar_attempt]': attempt.key} : {}),
    'line_items[0][price]': prices[plan],
    'line_items[0][quantity]': '1',
    'payment_method_types[0]': 'card',
    'subscription_data[metadata][carburantradar_account]': account,
    success_url: env.STRIPE_RETURN_URL + '?plus=retour',
    cancel_url: env.STRIPE_RETURN_URL + '?plus=annule',
    expires_at: String(Math.floor(attempt.expires / 1000)),
  }, 'plus-checkout-' + attempt.key);
  if (attempt.key.startsWith('v2-')) ledger.rememberCheckoutSession(account, attempt.key, session.id);
  return {url: session.url};
}

export async function eraseBillingAccount(ledger, env, account, now) {
  return ledger.withCheckoutLock(account, async () => {
    if (ledger.hasPendingCheckout(account, now)) throw new LedgerError('stripe_checkout_open', 409);
    const customer = ledger.customer(account);
    if (customer) {
      if (!billingReady(env)) throw new LedgerError('billing_unavailable', 503);
      const {data, has_more: more} = await stripe('GET', '/subscriptions?customer=' + customer + '&status=all&limit=100', env);
      if (!Array.isArray(data) || typeof more !== 'boolean') throw new LedgerError('billing_unavailable', 503);
      if (more || data.some(item => !['canceled', 'incomplete_expired'].includes(item.status))) {
        throw new LedgerError('stripe_subscription_pending', 409);
      }
      for (const item of data) {
        if (subscriptionId.test(item.id || '')) await readAndSaveSubscription(ledger, env, item.id, now);
      }
    }
    ledger.erase(account);
  });
}

export async function billingPortal(ledger, env, account) {
  if (!billingReady(env)) throw new LedgerError('billing_unavailable', 503);
  const customer = ledger.customer(account);
  if (!customer) throw new LedgerError('billing_account_missing', 404);
  const session = await stripe('POST', '/billing_portal/sessions', env, {
    customer, return_url: env.STRIPE_RETURN_URL + '?plus=gestion',
  });
  return {url: session.url};
}

// Les deux listes Stripe utilisent le même curseur. L'absence de tarif ou
// d'abonnement n'est établie qu'après lecture de la dernière page.
async function* stripePages(first, path, env) {
  let page = first;
  const cursors = new Set();
  for (;;) {
    if (!Array.isArray(page?.data)) throw new LedgerError('billing_unavailable', 503);
    yield page.data;
    if (page.has_more === false) return;
    const cursor = page.data.at(-1)?.id;
    if (page.has_more !== true || typeof cursor !== 'string' || !cursor ||
        cursors.has(cursor) || cursors.size >= 8) throw new LedgerError('billing_unavailable', 503);
    cursors.add(cursor);
    page = await stripe('GET', path + '&starting_after=' + encodeURIComponent(cursor), env);
  }
}

async function findCustomerSubscription(customer, env, account, ledger) {
  const path = '/subscriptions?customer=' + encodeURIComponent(customer) + '&status=all&limit=100';
  let latest = null;
  for await (const entries of stripePages(await stripe('GET', path, env), path, env)) {
    for (const entry of entries) {
      if (!subscriptionId.test(entry.id || '')) throw new LedgerError('billing_unavailable', 503);
      if (entry.metadata?.carburantradar_account !== account && ledger.subscriptionRecord(entry.id)?.account !== account) continue;
      if (!closedStatuses.has(entry.status)) return entry;
      latest ??= entry;
    }
  }
  return latest;
}

async function plusItem(subscription, env) {
  const prices = Object.values(configuredPrices(env));
  const path = '/subscription_items?subscription=' + encodeURIComponent(subscription.id) + '&limit=100';
  for await (const entries of stripePages(subscription.items, path, env)) {
    const item = entries.find(entry => prices.includes(entry.price?.id));
    if (item) return item;
  }
  return null;
}

async function readAndSaveSubscription(ledger, env, id, now, event) {
  return ledger.syncSubscription(id, async () => {
    if (event && ledger.hasStripeEvent(event)) return;
    const subscription = await stripe('GET', '/subscriptions/' + id + '?expand%5B%5D=latest_invoice', env);
    if (subscription.id !== id) throw new LedgerError('billing_unavailable', 503);
    const saved = ledger.subscriptionRecord(id);
    const account = saved?.account || subscription.metadata?.carburantradar_account;
    if (subscription.livemode !== (billingMode(env) === 'live') || !/^[a-f0-9]{64}$/.test(account || '') ||
        ledger.customer(account) !== subscription.customer) return;
    const prices = configuredPrices(env);
    const terminal = ['canceled', 'incomplete_expired'].includes(subscription.status);
    const item = terminal && saved ? null : await plusItem(subscription, env);
    if (!item) {
      if (saved) ledger.saveStripeSubscription(id, account, {until: 0, status: subscription.status,
        plan: terminal ? saved.plan : null, periodEnd: terminal ? saved.period_end : null,
        cancelAtPeriodEnd: subscription.cancel_at_period_end === true}, event, now);
      return;
    }
    const plan = item.price.id === prices.month ? 'month' : 'year';
    const periodEnd = Number.isSafeInteger(item.current_period_end) ? item.current_period_end * 1000 : null;
    const paid = subscription.latest_invoice?.status === 'paid';
    const renewalPending = subscription.status === 'active' && !subscription.cancel_at_period_end &&
      subscription.latest_invoice?.billing_reason === 'subscription_cycle' &&
      subscription.latest_invoice?.status === 'draft' && subscription.latest_invoice?.auto_advance === true;
    const status = subscription.status === 'active' && !paid ? 'past_due' : subscription.status;
    const until = ['active', 'past_due'].includes(status) ? periodEnd || 0 : 0;
    ledger.saveStripeSubscription(id, account, {plan, periodEnd, until, status, renewalPending,
      cancelAtPeriodEnd: subscription.cancel_at_period_end === true}, event, now);
  });
}

export async function reconcileBilling(ledger, env, account, now, force) {
  const customer = ledger.customer(account);
  if (!customer || !billingReady(env)) return;
  if (!force) {
    const saved = ledger.billingDetails(account);
    if (saved?.plan && (!['active', 'past_due'].includes(saved.status) ||
        saved.cancelAtPeriodEnd || saved.paidUntil > now)) return;
  }
  await ledger.refreshBilling(account, now, async () => {
    const latest = await findCustomerSubscription(customer, env, account, ledger);
    if (latest) await readAndSaveSubscription(ledger, env, latest.id, now);
  });
}

export async function verifyStripeEvent(raw, signature, secret, now) {
  const values = (signature || '').split(',').map(field => field.trim().split('='));
  const value = values.find(([name]) => name === 't')?.[1];
  if (!/^\d{1,12}$/.test(value || '') || Math.abs(now / 1000 - Number(value)) > 300) return null;
  const signatures = values.filter(([name, hash]) => name === 'v1' && /^[a-f0-9]{64}$/i.test(hash || ''));
  if (!signatures.length) return null;
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), {name: 'HMAC', hash: 'SHA-256'}, false, ['verify']);
  const prefix = encoder.encode(value + '.');
  const buffer = new Uint8Array(prefix.length + raw.byteLength);
  buffer.set(prefix);
  buffer.set(raw, prefix.length);
  for (const [, hash] of signatures) {
    const bytes = Uint8Array.from(hash.match(/../g), pair => parseInt(pair, 16));
    if (await crypto.subtle.verify('HMAC', key, bytes, buffer)) {
      try { return JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(raw)); } catch { return null; }
    }
  }
  return null;
}

export async function stripeWebhook(request, ledger, env, now) {
  if (!billingReady(env)) throw new LedgerError('billing_unavailable', 503);
  const raw = new Uint8Array(await request.arrayBuffer());
  const event = await verifyStripeEvent(raw, request.headers.get('Stripe-Signature'), env.STRIPE_WEBHOOK_SECRET, now);
  if (!event || event.livemode !== (billingMode(env) === 'live')) throw new LedgerError('stripe_signature_invalid');
  const object = event.data?.object;
  const id = subscriptionEvents.has(event.type) ? object?.id
    : invoiceEvents.has(event.type) ? (object?.parent?.subscription_details?.subscription || object?.subscription)
    : event.type === 'checkout.session.completed' && object?.mode === 'subscription' ? object.subscription : null;
  if (!id) return {received: true};
  if (!subscriptionId.test(id) || !/^evt_[a-zA-Z0-9_]+$/.test(event.id || '')) {
    throw new LedgerError('stripe_event_invalid');
  }
  // Relire la version actuelle pour que l'ordre de livraison des événements n'ait pas d'effet.
  await readAndSaveSubscription(ledger, env, id, now, event.id);
  if (event.type === 'checkout.session.completed' && object.mode === 'subscription') {
    ledger.completeCheckoutSession(object);
  }
  return {received: true};
}
