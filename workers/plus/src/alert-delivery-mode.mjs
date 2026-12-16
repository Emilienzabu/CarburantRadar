export function alertDeliveryEnabled(env, country) {
  return env.PLUS_ALERTS_DELIVERY === '1' ||
    (env.PLUS_ALERTS_ES_LIVE === '1' && (country === undefined || country === 'espagne')) ||
    (env.PLUS_ALERTS_IT_LIVE === '1' && (country === undefined || country === 'italie'));
}
