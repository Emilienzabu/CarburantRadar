export class LedgerError extends Error {
  constructor(code, status = 400) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

const fuels = {
  france: ['Gazole', 'SP95', 'SP98', 'E10', 'E85', 'GPLc'],
  espagne: ['GasoleoA', 'GasoleoPremium', 'Gasolina95', 'Gasolina98', 'GLP'],
  italie: ['benzina', 'gasolio', 'gpl', 'metano'],
};
const pushHosts = new Set(['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com']);

export function extraAlert(value, {preview = false, legacyThreshold} = {}) {
  const {name, lat, lon, carburant, rayon, seuil, sub} = value || {};
  const country = value?.country ?? 'france';
  if (typeof name !== 'string' || !name.trim() || name.length > 80 ||
      !Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lon) || Math.abs(lon) > 180 ||
      !Object.hasOwn(fuels, country) || !fuels[country].includes(carburant) || ![5, 10, 20, 50].includes(rayon) ||
      !([1, 2, 3, 4, 5, 6].includes(seuil) || (seuil === 8 && legacyThreshold === 8))) {
    throw new LedgerError('extra_alert_invalid');
  }
  const settings = {name: name.trim(), lat, lon, carburant, rayon, seuil, ...(country !== 'france' && {country})};
  return preview ? settings : {...settings, sub: alertSubscription(sub)};
}

export function alertSubscription(sub) {
  const endpoint = typeof sub?.endpoint === 'string' && URL.canParse(sub.endpoint) ? new URL(sub.endpoint) : null;
  const keys = sub?.keys;
  if (endpoint?.protocol !== 'https:' ||
      !(pushHosts.has(endpoint.hostname) || endpoint.hostname.endsWith('.notify.windows.com')) || endpoint.port ||
      endpoint.username || endpoint.password || endpoint.hash || endpoint.href.length > 2000 ||
      typeof keys?.p256dh !== 'string' || !/^[\w-]{87}$/.test(keys.p256dh) ||
      typeof keys?.auth !== 'string' || !/^[\w-]{22}$/.test(keys.auth)) {
    throw new LedgerError('extra_alert_invalid');
  }
  return {endpoint: endpoint.href, keys: {p256dh: keys.p256dh, auth: keys.auth}};
}

export const EXTRA_ALERT_LIMIT = 12;

export function operationId(value) {
  if (typeof value !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value)) {
    throw new LedgerError('operation_invalid');
  }
  return value;
}
