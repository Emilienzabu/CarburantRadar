import { LedgerError } from './ledger.mjs';
import { beginCheckout, billingPortal, billingReady, reconcileBilling, stripeWebhook } from './billing.mjs';
import { detailedAnalysis, detailedTrip } from './advanced.mjs';
import {radarParameters, searchRadar} from './radar.mjs';

const advancedInFlight = new WeakMap();

async function prepareAdvanced(ledger, account, work) {
  if (!advancedInFlight.has(ledger)) advancedInFlight.set(ledger, new Set());
  const pending = advancedInFlight.get(ledger);
  if (pending.has(account)) throw new LedgerError('advanced_in_progress', 409);
  pending.add(account);
  try { return await work(); }
  finally { pending.delete(account); }
}

function reply(payload, status = 200) {
  return Response.json(payload, {status, headers: {'cache-control': 'no-store'}});
}

function accountStatus(ledger, env, account, now, created) {
  const status = ledger.status(account, now, created);
  status.history = ledger.history(account);
  if (env.PLUS_REWARD_SIMULATION === '1') {
    status.rewards = ledger.previewRewards(account, now, ...rewardConfig(env));
  }
  const analysis = ledger.analysis(account, now);
  if (env.PLUS_ANALYSIS_PREVIEW === '1') status.analysis = analysis;
  if (env.PLUS_RADAR_PREVIEW === '1') status.radar = ledger.radar(account, now);
  if (env.PLUS_TRIP_PREVIEW === '1') status.trip = true;
  if (env.PLUS_ALERTS_PREVIEW === '1') {
    const preview = env.PLUS_ALERTS_DELIVERY !== '1';
    status.alerts = ledger.alerts(account, now, created, preview);
    if (preview) status.alertsPreview = true;
  }
  if (billingReady(env)) {
    status.billing = {test: true, hasCustomer: !!ledger.customer(account),
      canCheckout: !ledger.hasOpenSubscription(account), subscription: ledger.billingDetails(account)};
  }
  return status;
}

function rewardConfig(env) {
  const limit = Number(env.PLUS_REWARD_LIMIT ?? 10);
  const hours = Number(env.PLUS_REWARD_WINDOW_HOURS ?? 5);
  return [
    Number.isSafeInteger(limit) && limit > 0 && limit <= 100 ? limit : 10,
    Number.isFinite(hours) && hours > 0 && hours <= 48 ? hours * 3600000 : 18000000,
  ];
}

async function adminAuthorized(request, secret) {
  if (typeof secret !== 'string' || secret.length < 32) return false;
  const provided = request.headers.get('authorization');
  if (!provided?.startsWith('Bearer ')) return false;
  const encoder = new TextEncoder();
  const [expected, received] = await Promise.all([secret, provided.slice(7)].map(value =>
    crypto.subtle.digest('SHA-256', encoder.encode(value))));
  const reference = new Uint8Array(expected);
  const candidate = new Uint8Array(received);
  let mismatch = 0;
  for (let i = 0; i < reference.length; i++) mismatch |= reference[i] ^ candidate[i];
  return mismatch === 0;
}

export async function handleRequest(request, ledger, adminToken, now = Date.now(), billingEnv = {}, clock = () => now) {
  const {pathname} = new URL(request.url);
  if (request.method !== 'POST') return reply({error: 'method_not_allowed'}, 405);
  if (['/issue', '/reward', '/scheduled/alerts', '/scheduled/reserve', '/scheduled/remove'].includes(pathname) &&
      !(await adminAuthorized(request, adminToken))) {
    return reply({error: 'admin_required'}, 403);
  }
  try {
    if (pathname === '/stripe/webhook') return reply(await stripeWebhook(request, ledger, billingEnv, now));
    const data = await request.json().catch(() => null);
    if (!data || typeof data !== 'object' || Array.isArray(data)) return reply({error: 'invalid_request'}, 400);
    if (pathname === '/issue') return reply(await ledger.issue(data, now), 201);
    if (pathname.startsWith('/scheduled/') && billingEnv.PLUS_ALERTS_DELIVERY !== '1') {
      throw new LedgerError('extra_alert_unavailable', 503);
    }
    if (pathname === '/scheduled/alerts') {
      const after = data.cursor ?? '';
      if (typeof after !== 'string' || after.length > 300) throw new LedgerError('invalid_request');
      return reply(ledger.scheduledAlerts(after, now));
    }
    const {account, code, created} = data;
    if (typeof account !== 'string' || !account.trim() || account.length > 256) {
      return reply({error: 'account_required'}, 401);
    }
    switch (pathname) {
      case '/status': {
        try { await reconcileBilling(ledger, billingEnv, account, now, data.refresh === true); }
        catch { /* L’accès déjà confirmé reste consultable si Stripe est indisponible. */ }
        return reply(accountStatus(ledger, billingEnv, account, now, created));
      }
      case '/claim': {
        const {claimed} = ledger.claim(account, now, created);
        return reply({...accountStatus(ledger, billingEnv, account, now, created), claimed});
      }
      case '/simulation/start':
      case '/simulation/finish': {
        if (billingEnv.PLUS_REWARD_SIMULATION !== '1') throw new LedgerError('not_found', 404);
        const config = rewardConfig(billingEnv);
        if (pathname === '/simulation/start') return reply(ledger.startPreviewAd(account, now, ...config));
        const rewarded = ledger.finishPreviewAd(account, data.id, now, created, ...config);
        return reply({...accountStatus(ledger, billingEnv, account, now, created), rewarded});
      }
      case '/preview': return reply(await ledger.preview(account, code, now));
      case '/redeem':
        await ledger.redeem(account, code, now, created);
        return reply(accountStatus(ledger, billingEnv, account, now, created));
      case '/checkout': return reply(await beginCheckout(ledger, billingEnv, account, data.plan, now, created));
      case '/portal': return reply(await billingPortal(ledger, billingEnv, account));
      case '/radar': {
        if (billingEnv.PLUS_RADAR_PREVIEW !== '1') throw new LedgerError('radar_unavailable', 503);
        const params = radarParameters(data.params);
        const activate = data.activate === true;
        ledger.checkRadar(account, now, created, activate);
        const {results, completedAt, usable} = await searchRadar(params, clock);
        ledger.completeRadar(account, completedAt, created, activate, usable);
        return reply({...accountStatus(ledger, billingEnv, account, completedAt, created), results});
      }
      case '/analysis': {
        if (billingEnv.PLUS_ANALYSIS_PREVIEW !== '1') throw new LedgerError('analysis_unavailable', 503);
        const state = ledger.status(account, now, created);
        const hasAccess = state.plus.active || ledger.analysis(account, now).unlocked;
        if (!hasAccess && data.confirm !== true) throw new LedgerError('confirmation_required', 409);
        if (!hasAccess && state.credits < 1) throw new LedgerError('credits_insufficient', 409);
        const result = await prepareAdvanced(ledger, account, () => detailedAnalysis(data.params, now));
        if (data.confirm === true) ledger.unlockAnalysis(account, now, created);
        else if (!ledger.status(account, now, created).plus.active && !ledger.analysis(account, now).unlocked) {
          throw new LedgerError('confirmation_required', 409);
        }
        return reply({...accountStatus(ledger, billingEnv, account, now, created), result});
      }
      case '/trip':
      case '/trip/available': {
        if (billingEnv.PLUS_TRIP_PREVIEW !== '1') throw new LedgerError('trip_unavailable', 503);
        const {origin, destination, fuel, liters, consumption} = data.params || {};
        const encoded = new TextEncoder().encode(JSON.stringify({
          origin: origin && {lat: origin.lat, lon: origin.lon},
          destination: destination && {lat: destination.lat, lon: destination.lon},
          fuel, liters, consumption,
        }));
        const params = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', encoded)),
          byte => byte.toString(16).padStart(2, '0')).join('');
        const existing = (pathname === '/trip' && ledger.tripResult(account, data.id, params, now)) ||
          ledger.availableTrip(account, params, now);
        if (pathname === '/trip/available') {
          return reply({...accountStatus(ledger, billingEnv, account, now, created), result: existing});
        }
        if (existing) return reply({...accountStatus(ledger, billingEnv, account, now, created), result: existing});
        const state = ledger.status(account, now, created);
        if (!state.plus.active && data.confirm !== true) throw new LedgerError('confirmation_required', 409);
        if (!state.plus.active && state.credits < 1) throw new LedgerError('credits_insufficient', 409);
        return await prepareAdvanced(ledger, account, async () => {
          const result = await detailedTrip(data.params, billingEnv.PLUS_OSRM_URL);
          const completedAt = clock();
          const saved = ledger.saveTripResult(account, data.id, params, result, completedAt, created, data.confirm === true);
          return reply({...accountStatus(ledger, billingEnv, account, completedAt, created), result: saved});
        });
      }
      case '/alerts/add':
      case '/alerts/edit':
      case '/alerts/renew':
      case '/alerts/toggle':
      case '/alerts/remove': {
        if (billingEnv.PLUS_ALERTS_PREVIEW !== '1') throw new LedgerError('extra_alert_unavailable', 503);
        const preview = billingEnv.PLUS_ALERTS_DELIVERY !== '1';
        if (pathname === '/alerts/add') ledger.addAlert(account, data.id, data.settings, now, created, data.confirm === true, preview);
        if (pathname === '/alerts/edit') ledger.editAlert(account, data.id, data.settings, preview);
        if (pathname === '/alerts/renew') ledger.setAlertActive(account, data.id, true, data.sub, preview);
        if (pathname === '/alerts/toggle') ledger.setAlertActive(account, data.id, data.active, data.sub, preview);
        if (pathname === '/alerts/remove') ledger.removeAlert(account, data.id);
        return reply(accountStatus(ledger, billingEnv, account, now, created));
      }
      case '/reward': return reply(ledger.reward(account, data.event, now, created));
      case '/scheduled/reserve': return reply({reserved: ledger.reserveAlertDelivery(account, data.id, now, data.endpoint)});
      case '/scheduled/remove':
        ledger.detachAlertSubscription(account, data.id, data.endpoint);
        return reply({detached: true});
      default: return reply({error: 'not_found'}, 404);
    }
  } catch (error) {
    if (pathname === '/radar' && (!(error instanceof LedgerError) || error.status >= 500)) {
      return reply({error: 'radar_unavailable'}, 503);
    }
    if (error instanceof LedgerError) return reply({error: error.code}, error.status);
    if (pathname === '/analysis' || pathname === '/trip') return reply({error: 'advanced_service_unavailable'}, 503);
    throw error;
  }
}
