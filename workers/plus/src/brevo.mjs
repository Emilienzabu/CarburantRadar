const sender = {email: 'contact@carburantradar.fr', name: 'CarburantRadar'};
const previewOrigin = 'https://carburant-plus-preprod.emilienzabukovec09.workers.dev';
const productionOrigin = 'https://carburantradar.fr';
const messages = {
  verify: ['Confirme ton adresse e-mail', 'Tu as demandé à créer un compte CarburantRadar. Confirme ton adresse pour choisir ton mot de passe et terminer ton inscription.', 'Confirmer mon adresse'],
  reset: ['Réinitialise ton mot de passe', 'Tu as demandé un nouveau mot de passe pour ton compte CarburantRadar.', 'Choisir un nouveau mot de passe'],
  delete: ['Confirme la suppression de ton compte', 'Tu as demandé la suppression de ton compte de préproduction. Après confirmation, ton compte et ses données locales à la préproduction seront supprimés.', 'Examiner la suppression'],
  verified: ['Ton compte est prêt', 'Ton adresse est confirmée. Tu peux maintenant te connecter à CarburantRadar.'],
  'reset-done': ['Ton mot de passe a été modifié', 'Ton nouveau mot de passe est actif. Tes anciennes sessions ont été fermées. Si tu ne reconnais pas cette modification, contacte-nous.'],
  deleted: ['Ton compte de test a été supprimé', 'La suppression de ton compte CarburantRadar de préproduction est terminée. Les éventuelles factures de test restent dans Stripe.'],
};

export function allowedTestRecipient(env, email) {
  return new Set((env.BREVO_TEST_RECIPIENTS || '').split(',').map(value => value.trim().toLowerCase()).filter(Boolean)).has(email);
}

const productionMessages = {
  delete: ['Confirme la suppression de ton compte', 'Tu as demandé la suppression de ton compte CarburantRadar. Ouvre la page pour examiner et confirmer ta demande.', 'Examiner la suppression'],
  deleted: ['Ton compte a été supprimé', 'La suppression de ton compte CarburantRadar est terminée. Les éventuelles factures restent disponibles auprès du service de facturation.'],
};

export function messageFor(email, kind, code, production = false) {
  if (!Object.hasOwn(messages, kind)) throw new Error('Invalid mail kind');
  const [subject, description, action] = (production && productionMessages[kind]) || messages[kind];
  const origin = production ? productionOrigin : previewOrigin;
  if (action && !/^[a-f0-9]{48}$/.test(code || '')) throw new Error('Invalid mail link');
  const path = production ? '/france/compte.html' : '/france/compte';
  const link = action ? origin + path + '#' + kind + '=' + code : '';
  const footer = 'Si tu n’as pas fait cette demande, tu peux ignorer ce message ou écrire à ' + sender.email + '.';
  const expiry = 'Ce lien est valable 15 minutes et s’utilise une seule fois.';
  const textContent = [subject, description, ...(action ? [action + ' : ' + link, expiry] : []), footer].join('\n\n');
  const htmlContent = `<!doctype html><html lang="fr"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1"></head>
    <body style="margin:0;background:#f5f2ea;font-family:Arial,sans-serif;color:#18181b">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:24px 12px">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#fff;border-radius:14px">
    <tr><td style="padding:24px;background:#18181b;color:#fff;font-size:19px;font-weight:bold">
    <img src="${origin}/icons/icon-96.png" width="40" height="40" alt="" style="vertical-align:middle;margin-right:10px">CarburantRadar</td></tr>
    <tr><td style="padding:24px;font-size:16px;line-height:1.55">
    <h1 style="font-size:24px;line-height:1.25;margin:0 0 16px">${subject}</h1><p>${description}</p>
    ${action ? `<p><a href="${link}" style="display:inline-block;padding:12px 18px;border-radius:8px;background:#f5a623;color:#18181b;text-decoration:none;font-weight:bold">${action}</a></p><p>${expiry}</p>` : ''}
    <p style="font-size:13px;color:#52525b">${footer}</p>${production ? '' : '<p style="font-size:12px;color:#52525b">Préproduction CarburantRadar</p>'}
    </td></tr></table></td></tr></table></body></html>`;
  return {sender, to: [{email}], subject, textContent, htmlContent, tags: [production ? 'carburantradar-account' : 'carburantradar-preprod']};
}

export async function sendBrevo(env, email, kind, code, fetcher = fetch) {
  if (!env.BREVO_API_KEY || !allowedTestRecipient(env, email)) throw new Error('Mail unavailable');
  return deliverMessage(env, messageFor(email, kind, code), fetcher);
}

export async function verifyBrevoSender(env, fetcher = fetch) {
  if (!env.BREVO_API_KEY) return {provider: 'missing_key', senderVerified: false};
  const response = await fetcher('https://api.brevo.com/v3/senders', {
    headers: {'api-key': env.BREVO_API_KEY, Accept: 'application/json'},
    redirect: 'manual', signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) return {provider: response.status, senderVerified: false};
  const data = await response.json();
  const senderVerified = Array.isArray(data.senders) &&
    data.senders.some(entry => entry.email?.toLowerCase() === sender.email && entry.active === true);
  return {provider: response.status, senderVerified};
}

export async function sendProductionBrevo(env, email, kind, code, fetcher = fetch) {
  if (env.ACCOUNT_MAIL_LIVE !== '1' || !env.BREVO_API_KEY ||
      typeof email !== 'string' || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Mail unavailable');
  }
  return deliverMessage(env, messageFor(email, kind, code, true), fetcher);
}

async function deliverMessage(env, message, fetcher) {
  let response;
  try {
    response = await fetcher('https://api.brevo.com/v3/smtp/email', {
      method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(6000),
      headers: {'api-key': env.BREVO_API_KEY, 'Content-Type': 'application/json'},
      body: JSON.stringify(message),
    });
  } catch (error) {
    console.warn('brevo_delivery', {stage: error?.name === 'TimeoutError' ? 'timeout' : 'transport'});
    throw new Error('Mail unavailable');
  }
  if (response.status === 201) {
    await response.body?.cancel().catch(() => {});
    return;
  }
  const payload = await response.json().catch(() => null);
  console.warn('brevo_delivery', safeBrevoError(response.status, payload));
  throw new Error('Mail unavailable');
}

const knownCodes = new Set(['unauthorized', 'permission_denied', 'forbidden', 'invalid_parameter', 'missing_parameter',
  'not_enough_credits', 'out_of_range', 'method_not_allowed', 'document_not_found', 'duplicate_parameter']);

// Only fixed messages enter logs. Provider text can contain IPs, addresses or request values.
export function safeBrevoError(status, payload) {
  const message = typeof payload?.message === 'string' ? payload.message : '';
  const reason = [
    [/unrecogni[sz]ed IP|unauthori[sz]ed IP|IP address.*(?:block|allow|authori[sz])/i, 'Adresse IP refusée par Brevo'],
    [/not yet activated|not activated|platform.*disabled|smtp.*disabled|account.*suspended/i, 'Service transactionnel désactivé, suspendu ou non activé'],
    [/key not found|invalid.*api.key|api.key.*(?:invalid|missing|not found)/i, 'Clé API inconnue, manquante ou invalide'],
    [/permission|scope|not allowed to access|access denied/i, 'Permission API insuffisante'],
    [/sender.*(?:invalid|not valid|not verified|not authori[sz]ed)/i, 'Expéditeur refusé'],
    [/quota|credits|rate limit|too many requests/i, 'Quota ou limite Brevo atteint'],
    [/required|invalid|missing/i, 'Paramètre de la requête absent ou invalide'],
  ].find(([pattern]) => pattern.test(message))?.[1];
  return {stage: 'response', httpStatus: status, code: knownCodes.has(payload?.code) ? payload.code : 'other',
    message: reason || 'Message Brevo non reconnu, masqué'};
}

export function compensationGiftMessage(email, code) {
  if (!/^[0-9A-F]{4}(?:-[0-9A-F]{4}){5}$/.test(code || '')) throw new Error('Invalid gift code');
  const page = productionOrigin + '/france/';
  const activate = page + '#cadeau=' + code;
  const copy = page + '#copier-cadeau=' + code;
  const subject = 'Un mois de CarburantRadar Plus offert';
  const apology = 'Nous sommes désolés pour les problèmes rencontrés sur CarburantRadar ces derniers jours.';
  const offer = 'Pour nous faire pardonner, nous vous offrons un mois de CarburantRadar Plus.';
  const instructions = 'Votre code est déjà rempli sur le site. Connectez-vous, puis sélectionnez « Vérifier le code » et « Activer le code ».';
  const terms = 'Gratuit, sans carte bancaire et sans renouvellement automatique.';
  const htmlContent = `<!doctype html><html lang="fr"><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1"></head>
  <body style="margin:0;background:#f5f2ea;color:#18181b;font-family:Arial,sans-serif">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:24px 12px">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#fff">
  <tr><td style="padding:20px 24px;background:#18181b;color:#fff;font-weight:bold">CarburantRadar</td></tr>
  <tr><td style="padding:24px;font-size:16px;line-height:1.55">
  <h1 style="font-size:26px;line-height:1.2;margin:0 0 16px">1 mois de Plus offert</h1>
  <p>${apology} ${offer}</p>
  <p style="padding:16px;background:#fff4dc;text-align:center;font-family:monospace;font-size:17px;font-weight:bold;overflow-wrap:anywhere">${code}</p>
  <p><a href="${activate}" style="display:inline-block;padding:12px 18px;background:#f5a623;color:#18181b;border-radius:8px;font-weight:bold;text-decoration:none">Activer mon mois gratuit</a></p>
  <p><a href="${copy}" style="display:inline-block;padding:10px 16px;border:1px solid #9a5c06;color:#744207;border-radius:8px;font-weight:bold;text-decoration:none">Copier mon code sur le site</a></p>
  <p>${instructions}</p><p style="color:#52525b;font-size:14px">${terms}</p><p>L’équipe CarburantRadar</p>
  </td></tr></table></td></tr></table></body></html>`;
  const textContent = [apology, offer, 'Votre code cadeau — ' + code, activate, instructions, terms, 'L’équipe CarburantRadar'].join('\n\n');
  return {sender, to: [{email}], subject, htmlContent, textContent, tags: ['carburantradar-compensation']};
}

export function contestMailEnabled(env) {
  return env.CONTEST_MAIL_LIVE === '1' && Boolean(env.BREVO_API_KEY);
}

export async function sendContestPrize(env, {email, code, account}) {
  if (!contestMailEnabled(env) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      !/^(?:[A-F0-9]{4}-){5}[A-F0-9]{4}$/.test(code)) throw new Error('Mail unavailable');
  const link = productionOrigin + '/france/#cadeau=' + code;
  const subject = 'Tu as gagné un mois de CarburantRadar Plus';
  const instructions = account?.startsWith('ig:')
    ? 'Connecte-toi ou crée un compte CarburantRadar. Sélectionne « Vérifier le code », puis « Activer le code ». Le code est utilisable une seule fois.'
    : 'Connecte-toi au compte utilisé pour le concours. Sélectionne « Vérifier le code », puis « Activer le code ».';
  return deliverMessage(env, {
    sender, to: [{email}], subject,
    textContent: subject + '\n\nTon code personnel : ' + code + '\n\n' + instructions + '\n' + link,
    htmlContent: `<!doctype html><html lang="fr"><meta charset="utf-8"><body style="font:16px Arial;color:#18181b">
      <h1>${subject}</h1><p>Bravo ! Voici ton code personnel.</p><p><strong>${code}</strong></p><p>${instructions}</p>
      <p><a style="display:inline-block;background:#ffb12d;padding:12px;border-radius:8px;color:#18181b" href="${link}">Ouvrir CarburantRadar</a></p></body></html>`,
    tags: ['carburantradar-concours'],
  }, fetch);
}
