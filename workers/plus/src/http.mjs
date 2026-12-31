import {internationalTripReceipt} from './international-trip-receipt.mjs';
import {alertDeliveryEnabled} from './alert-delivery-mode.mjs';
import {contestAdminAction, contestAdminRoutes, contestWindow, registerContest} from './contest.mjs';
import { LedgerError } from './ledger.mjs';
import { beginCheckout, billingPortal, billingAmounts, billingMode, checkoutEnabled, eraseBillingAccount, reconcileBilling, stripeWebhook } from './billing.mjs';
import { detailedAnalysis, detailedTrip } from './advanced.mjs';
import {radarParameters, searchRadar} from './radar.mjs';

const advancedInFlight = new WeakMap();
const sensitiveLimits = new Map([
  ['/preview', ['codes', 12, 900000]],
  ['/redeem', ['codes', 12, 900000]],
  ['/checkout', ['checkout', 8, 900000]],
  ['/portal', ['portal', 12, 900000]],
  ['/simulation/start', ['simulation', 50, 300000]],
  ['/simulation/finish', ['simulation', 50, 300000]],
  ['/radar', ['advanced', 60, 300000]],
  ['/analysis', ['advanced', 60, 300000]],
  ['/trip', ['advanced', 60, 300000]],
  ['/trip/complete', ['advanced', 60, 300000]],
]);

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

function accountStatus(ledger, env, account, now, created, simulation) {
  const status = ledger.status(account, now, created);
  status.history = ledger.freeAccess ? [] : ledger.history(account);
  if (simulation) status.rewards = ledger.previewRewards(account, now);
  const analysis = ledger.analysis(account, now);
  if (env.PLUS_ANALYSIS_PREVIEW === '1') status.analysis = analysis;
  if (env.PLUS_RADAR_PREVIEW === '1') status.radar = ledger.radar(account, now);
  if (env.PLUS_TRIP_PREVIEW === '1') status.trip = true;
  if (env.PLUS_ALERTS_PREVIEW === '1' || alertDeliveryEnabled(env)) {
    status.alerts = ledger.alerts(account, now, created, country => !alertDeliveryEnabled(env, country));
    if (env.PLUS_ALERTS_DELIVERY !== '1') status.alertsPreview = true;
    const countries = ['espagne', 'italie'].filter(country => alertDeliveryEnabled(env, country));
    if (countries.length) status.liveAlertCountries = countries;
  }
  if (account.startsWith('guest:')) {
    delete status.alerts;
    delete status.alertsPreview;
    delete status.liveAlertCountries;
    return status;
  }
  const mode = billingMode(env);
  if (mode && !ledger.freeAccess) {
    status.billing = {test: mode === 'test', amounts: billingAmounts(mode), hasCustomer: !!ledger.customer(account),
      canCheckout: checkoutEnabled(env, mode) && !ledger.hasOpenSubscription(account), subscription: ledger.billingDetails(account)};
  }
  return status;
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

export async function handleRequest(request, ledger, adminToken, now = Date.now(), billingEnv = {}, clock = () => now, preview = false) {
  const {pathname} = new URL(request.url);
  if (request.method !== 'POST') return reply({error: 'method_not_allowed'}, 405);
  if ((contestAdminRoutes.has(pathname) || ['/issue', '/gifts', '/gifts/delete', '/gifts/uses', '/reward', '/erase', '/migration/alert', '/migration/alert/remove', '/scheduled/alerts', '/scheduled/reserve', '/scheduled/remove'].includes(pathname)) &&
      !(await adminAuthorized(request, adminToken))) {
    return reply({error: 'admin_required'}, 403);
  }
  try {
    if (pathname === '/stripe/webhook') return reply(await stripeWebhook(request, ledger, billingEnv, now));
    const data = await request.json().catch(() => null);
    if (!data || typeof data !== 'object' || Array.isArray(data)) return reply({error: 'invalid_request'}, 400);
    if (contestAdminRoutes.has(pathname)) return reply(await contestAdminAction(ledger, billingEnv, pathname, data, now));
    if (pathname === '/contest/status') return reply(contestWindow(billingEnv, now));
    if (pathname === '/contest/enter') return reply(registerContest(ledger, billingEnv, data, now, true));
    if (pathname === '/issue') return reply(await ledger.issue(data, now), 201);
    if (pathname === '/gifts/delete') {
      if (typeof data.id !== 'string' || !/^[a-f0-9]{64}$/.test(data.id) ||
          !Number.isSafeInteger(data.usesLeft) || data.usesLeft < 0 || data.confirm !== true)
        throw new LedgerError('invalid_request');
      return reply(ledger.deleteGift(data.id, data.usesLeft, now));
    }
    if (pathname === '/gifts' || pathname === '/gifts/uses') {
      const offset = data.offset ?? 0;
      if (!Number.isSafeInteger(offset) || offset < 0 || pathname === '/gifts/uses' &&
          (typeof data.id !== 'string' || !/^[a-f0-9]{64}$/.test(data.id))) throw new LedgerError('invalid_request');
      return reply(pathname === '/gifts' ? ledger.adminGifts(offset) : ledger.adminGiftUses(data.id, offset));
    }
    if (pathname.startsWith('/scheduled/') && !alertDeliveryEnabled(billingEnv)) {
      throw new LedgerError('extra_alert_unavailable', 503);
    }
    if (pathname === '/scheduled/alerts') {
      const after = data.cursor ?? '';
      if (typeof after !== 'string' || after.length > 300) throw new LedgerError('invalid_request');
      const page = ledger.scheduledAlerts(after, now);
      return reply({...page, alerts: page.alerts.filter(alert => alertDeliveryEnabled(billingEnv, alert.country || 'france'))});
    }
    const {account, code, created} = data;
    if (typeof account !== 'string' || !account.trim() || account.length > 256) {
      return reply({error: 'account_required'}, 401);
    }
    if (pathname !== '/erase' && ledger.isErased(account)) return reply({error: 'account_erased'}, 410);
    if (pathname === '/contest/register') return reply(registerContest(ledger, billingEnv, data, now));
    const simulation = preview && billingEnv.PLUS_REWARD_SIMULATION === '1' &&
      billingEnv.PLUS_BILLING_TEST === '1' && billingEnv.PLUS_BILLING_LIVE !== '1' &&
      !/^(?:sk|rk)_live_/.test(billingEnv.STRIPE_SECRET_KEY || '');
    if (pathname.startsWith('/simulation/') && !simulation) throw new LedgerError('not_found', 404);
    if (ledger.freeAccess && ['/checkout', '/claim', '/simulation/start', '/simulation/finish'].includes(pathname))
      throw new LedgerError('not_found', 404);
    const limit = sensitiveLimits.get(pathname);
    if (limit) ledger.limit(account, limit[0], now, limit[1], limit[2]);
    const status = (at = now) => accountStatus(ledger, billingEnv, account, at, created, simulation);
    switch (pathname) {
      case '/migration/alert':
        return reply({imported: ledger.importLegacyAlert(account, data.id, data.settings)});
      case '/migration/alert/remove':
        ledger.removeLegacyAlert(account, data.id);
        return reply({removed: true});
      case '/erase':
        await eraseBillingAccount(ledger, billingEnv, account, now);
        return reply({erased: true});
      case '/status': {
        try { await reconcileBilling(ledger, billingEnv, account, now, data.refresh === true); }
        catch { /* L’accès déjà confirmé reste consultable si Stripe est indisponible. */ }
        return reply(status());
      }
      case '/claim': {
        const {claimed} = ledger.claim(account, now, created);
        return reply({...status(), claimed});
      }
      case '/simulation/start':
      case '/simulation/finish': {
        if (pathname === '/simulation/start') return reply(ledger.startPreviewAd(account, now));
        const rewarded = ledger.finishPreviewAd(account, data.id, now, created);
        return reply({...status(), rewarded});
      }
      case '/preview': return reply(await ledger.preview(account, code, now));
      case '/redeem':
        await ledger.redeem(account, code, now, created, data.email);
        return reply(status());
      case '/checkout': return reply(await beginCheckout(ledger, billingEnv, account, data.plan, now, created));
      case '/portal': return reply(await billingPortal(ledger, billingEnv, account));
      case '/radar': {
        if (billingEnv.PLUS_RADAR_PREVIEW !== '1') throw new LedgerError('radar_unavailable', 503);
        const params = radarParameters(data.params);
        const activate = data.activate === true;
        ledger.checkRadar(account, now, created, activate);
        const {results, completedAt, usable, observedAt} = await searchRadar(params, clock);
        ledger.completeRadar(account, completedAt, created, activate, usable);
        return reply({...status(completedAt), results, observedAt});
      }
      case '/analysis': {
        if (billingEnv.PLUS_ANALYSIS_PREVIEW !== '1') throw new LedgerError('analysis_unavailable', 503);
        const state = ledger.status(account, now, created);
        const hasAccess = ledger.freeAccess || state.plus.active || ledger.analysis(account, now).unlocked;
        if (!hasAccess && data.confirm !== true) throw new LedgerError('confirmation_required', 409);
        if (!hasAccess && state.credits < 1) throw new LedgerError('credits_insufficient', 409);
        const result = await prepareAdvanced(ledger, account, () => detailedAnalysis(data.params, now));
        if (data.confirm === true) ledger.unlockAnalysis(account, now, created);
        else if (!ledger.freeAccess && !ledger.status(account, now, created).plus.active && !ledger.analysis(account, now).unlocked) {
          throw new LedgerError('confirmation_required', 409);
        }
        return reply({...status(), result});
      }
      case '/trip':
      case '/trip/complete':
      case '/trip/available': {
        if (billingEnv.PLUS_TRIP_PREVIEW !== '1') throw new LedgerError('trip_unavailable', 503);
        const {origin, destination, fuel, liters, consumption, country} = data.params || {};
        const encoded = new TextEncoder().encode(JSON.stringify({
          origin: origin && {lat: origin.lat, lon: origin.lon},
          destination: destination && {lat: destination.lat, lon: destination.lon},
          fuel, liters, consumption, country: country === 'france' ? undefined : country,
        }));
        const params = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', encoded)),
          byte => byte.toString(16).padStart(2, '0')).join('');
        const existing = (pathname !== '/trip/available' && ledger.tripResult(account, data.id, params, now)) ||
          ledger.availableTrip(account, params, now);
        if (pathname === '/trip/available') {
          return reply({...status(), result: existing});
        }
        if (existing) return reply({...status(), result: existing});
        const state = ledger.status(account, now, created);
        if (!ledger.freeAccess && !state.plus.active && data.confirm !== true) throw new LedgerError('confirmation_required', 409);
        if (!ledger.freeAccess && !state.plus.active && state.credits < 1) throw new LedgerError('credits_insufficient', 409);
        return await prepareAdvanced(ledger, account, async () => {
          const result = pathname === '/trip/complete'
            ? await internationalTripReceipt(data.params, data.comparison)
            : await detailedTrip(data.params, billingEnv.PLUS_OSRM_URL);
          const completedAt = clock();
          const saved = ledger.saveTripResult(account, data.id, params, result, completedAt, created, data.confirm === true);
          return reply({...status(completedAt), result: saved});
        });
      }
      case '/alerts/add':
      case '/alerts/edit':
      case '/alerts/renew':
      case '/alerts/toggle':
      case '/alerts/remove': {
        if (billingEnv.PLUS_ALERTS_PREVIEW !== '1' && !alertDeliveryEnabled(billingEnv)) {
          throw new LedgerError('extra_alert_unavailable', 503);
        }
        const removing = pathname === '/alerts/remove';
        const existing = pathname === '/alerts/add' ? null : ledger.findAlert(account, data.id, !removing);
        if (removing && !existing) {
          ledger.removeAlert(account, data.id);
          return reply(status());
        }
        const country = (existing ? JSON.parse(existing.data) : data.settings)?.country || 'france';
        const preview = !alertDeliveryEnabled(billingEnv, country);
        if (preview && billingEnv.PLUS_ALERTS_PREVIEW !== '1') throw new LedgerError('extra_alert_unavailable', 503);
        if (pathname === '/alerts/add') ledger.addAlert(account, data.id, data.settings, now, created, data.confirm === true, preview);
        if (pathname === '/alerts/edit') ledger.editAlert(account, data.id, data.settings, preview);
        if (pathname === '/alerts/renew') ledger.setAlertActive(account, data.id, true, data.sub, preview);
        if (pathname === '/alerts/toggle') ledger.setAlertActive(account, data.id, data.active, data.sub, preview);
        if (pathname === '/alerts/remove') ledger.removeAlert(account, data.id);
        return reply(status());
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
    if (pathname === '/analysis' || pathname === '/trip' || pathname === '/trip/complete') return reply({error: 'advanced_service_unavailable'}, 503);
    throw error;
  }
}
