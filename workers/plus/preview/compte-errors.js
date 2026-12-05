globalThis.crAccountError = (code, status, fallback) => {
  const messages = {
    invalid_credentials: 'Adresse e-mail ou mot de passe incorrect.',
    authentication_required: 'Ta session a expiré. Reconnecte-toi puis réessaie.',
    rate_limited: 'Trop de tentatives. Patiente quelques minutes puis réessaie.',
    invalid_request: 'Vérifie les informations saisies puis réessaie.',
    invalid_data: 'Les informations du compte ne peuvent pas être enregistrées.',
    verification_unavailable: 'L’envoi de l’e-mail est momentanément indisponible. Réessaie plus tard.',
    verification_invalid: 'Le lien est invalide, expiré ou déjà utilisé. Vérifie aussi l’adresse saisie.',
    link_invalid: 'Le lien est invalide, expiré ou déjà utilisé. Demande un nouveau lien.',
    subscription_open: 'Résilie ton abonnement de test et attends sa fin effective, puis demande un nouveau lien.',
    checkout_open: 'Une session de paiement de test est encore ouverte. Attends son expiration, puis demande un nouveau lien.',
    billing_in_progress: 'Une opération Stripe est en cours. Attends qu’elle se termine, puis demande un nouveau lien.',
    erasure_pending: 'La suppression a été interrompue. Ton compte reste protégé. Contacte le support pour terminer la suppression.',
    erasure_unavailable: 'La suppression est momentanément indisponible. Réessaie plus tard.',
    account_unavailable: 'Le compte est momentanément indisponible. Réessaie plus tard.',
  };
  if (Object.hasOwn(messages, code)) return messages[code];
  if (status === 429) return messages.rate_limited;
  return fallback;
};
