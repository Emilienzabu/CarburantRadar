(() => {
  const flows = {
    inscription: ['Créer un compte', 'Indique ton adresse de test pour recevoir un lien de vérification.', '/register', true, false, 'Envoyer le lien'],
    recuperation: ['Mot de passe oublié', 'Indique l’adresse utilisée pour ton compte de test.', '/account/recover', true, false, 'Envoyer le lien'],
    suppression: ['Demander la suppression', 'Saisis ton mot de passe pour demander un lien de confirmation.', '/account/delete', false, true, 'Envoyer le lien'],
    verify: ['Confirmer mon inscription', 'Saisis l’adresse qui a reçu ce lien et choisis un mot de passe.', '/verify-email', true, true, 'Activer mon compte'],
    reset: ['Nouveau mot de passe', 'Choisis un nouveau mot de passe. Les sessions existantes seront fermées.', '/account/reset', false, true, 'Enregistrer'],
    delete: ['Supprimer mon compte', 'Confirme la suppression définitive de ton compte et de ses données de préproduction.', '/account/confirm-delete', false, false, 'Supprimer mon compte'],
  };
  const get = id => document.getElementById(id);
  const [mode, code] = location.hash.slice(1).split('=');
  history.replaceState(null, '', location.pathname);
  const flow = Object.hasOwn(flows, mode) && flows[mode];
  const result = get('status');
  if (!flow || (['verify', 'reset', 'delete'].includes(mode) && !/^[a-f0-9]{48}$/.test(code || ''))) {
    result.textContent = 'Ce lien est incomplet ou invalide. Tu peux demander un nouveau lien depuis le site.';
    return;
  }
  const [title, description, endpoint, emailNeeded, passwordNeeded, button] = flow;
  get('title').textContent = title;
  get('intro').textContent = description;
  get('email-field').hidden = !(get('email').required = emailNeeded);
  get('password-field').hidden = !(get('password').required = passwordNeeded);
  get('password').autocomplete = mode === 'suppression' ? 'current-password' : 'new-password';
  get('submit').textContent = button;
  get('form').hidden = false;
  get('form').addEventListener('submit', async event => {
    event.preventDefault();
    get('submit').disabled = true;
    result.textContent = 'Un instant…';
    const headers = {'Content-Type': 'application/json'};
    if (mode === 'suppression') {
      const session = localStorage.getItem('cr_account_token');
      if (session) headers.Authorization = 'Bearer ' + session;
    }
    try {
      const response = await fetch(endpoint, {method: 'POST', headers, body: JSON.stringify({
        code, email: emailNeeded ? get('email').value : undefined,
        password: passwordNeeded ? get('password').value : undefined,
        ...(mode === 'verify' ? {data: {favs: {}, names: {}, reps: [], prefs: {}}} : {}),
      })});
      const data = await response.json();
      if (!response.ok) {
        if (response.status === 429) result.textContent = 'Trop de tentatives. Réessaie plus tard.';
        else if (data.error === 'subscription_open') result.textContent = 'Résilie d’abord ton abonnement de test, puis demande un nouveau lien.';
        else if (response.status === 401) result.textContent = 'Reconnecte-toi ou vérifie ton mot de passe, puis réessaie.';
        else if (response.status === 400 && code) result.textContent = 'Le lien est expiré, invalide ou déjà utilisé. Vérifie aussi l’adresse saisie.';
        else result.textContent = 'Cette opération est temporairement indisponible. Réessaie plus tard.';
        return;
      }
      if (mode === 'reset' || mode === 'delete') {
        if (localStorage.getItem('cr_account_email') === data.email) {
          localStorage.removeItem('cr_account_token');
          localStorage.removeItem('cr_account_email');
        }
      }
      get('form').hidden = true;
      result.textContent = ({
        inscription: 'Si cette adresse de test est autorisée, un lien de vérification sera envoyé.',
        recuperation: 'Si cette adresse correspond à un compte de test autorisé, un lien sera envoyé.',
        suppression: 'Consulte ta boîte mail pour confirmer la demande.',
        verify: 'Ton compte est actif. Tu peux te connecter.',
        reset: 'Mot de passe modifié. Reconnecte-toi avec le nouveau.',
        delete: 'Ton compte de préproduction a été supprimé.',
      })[mode];
    } catch {
      result.textContent = 'Connexion indisponible. Réessaie dans un instant.';
    } finally {
      get('password').value = '';
      get('submit').disabled = false;
    }
  });
})();
