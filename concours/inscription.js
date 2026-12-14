(() => {
  const api = 'https://carburant-proxy.emilienzabukovec09.workers.dev/plus/contest/';
  const form = document.getElementById('participation');
  const login = document.getElementById('connexion');
  const heading = document.getElementById('inscriptions');
  const calendar = document.getElementById('calendrier');
  const feedback = document.getElementById('retour');
  const button = form.querySelector('button');
  const format = new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'long', timeStyle: 'short', timeZone: 'Europe/Paris',
  });

  function show(message) {
    feedback.textContent = message;
    feedback.hidden = false;
  }

  function post(action, data = {}, session = '') {
    const headers = {'Content-Type': 'application/json'};
    if (session) headers.Authorization = 'Bearer ' + session;
    return fetch(api + action, {method: 'POST', headers, body: JSON.stringify(data)});
  }

  async function load() {
    try {
      const response = await post('status');
      if (!response.ok) return;
      const edition = await response.json();
      if (edition.open !== true || !Number.isFinite(edition.closesAt)) {
        if (Number.isFinite(edition.opensAt) && edition.opensAt > Date.now()) {
          calendar.textContent = 'Prochaine ouverture le ' + format.format(edition.opensAt) + ' (heure de Paris).';
        }
        return;
      }
      heading.textContent = 'Inscriptions ouvertes';
      calendar.textContent = 'Clôture le ' + format.format(edition.closesAt) + ' (heure de Paris).';
      const signedIn = Boolean(localStorage.getItem('cr_account_token'));
      login.hidden = signedIn;
      form.hidden = !signedIn;
      form.elements.email.value = localStorage.getItem('cr_account_email') || '';
    } catch {
      // The public page keeps its default closed state if the service is unreachable.
    }
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    button.disabled = true;
    try {
      const {email, name, instagram, follows} = form.elements;
      const response = await post('register', {
        email: email.value, name: name.value, instagram: instagram.value, follows: follows.checked,
      }, localStorage.getItem('cr_account_token') || '');
      const result = await response.json();
      if (response.ok && result.registered === true) {
        form.hidden = true;
        show('Ta participation est enregistrée.');
      } else if (response.status === 401) {
        form.hidden = true;
        login.hidden = false;
        show('Reconnecte-toi à ton compte pour participer.');
      } else if (result.error === 'contest_closed') {
        form.hidden = true;
        heading.textContent = 'Inscriptions fermées';
        calendar.textContent = 'Les inscriptions de cette édition sont terminées.';
        show('Le concours est clôturé.');
      } else if (result.error === 'contest_email_mismatch') {
        show('Indique l’adresse e-mail du compte auquel tu es connecté.');
      } else if (result.error === 'contest_invalid') {
        show('Vérifie ton pseudo public, ton pseudo Instagram et la case d’abonnement.');
      } else {
        show('L’inscription est indisponible pour le moment. Réessaie dans un instant.');
      }
    } catch {
      show('L’inscription est indisponible pour le moment. Réessaie dans un instant.');
    } finally {
      button.disabled = false;
    }
  });

  load();
})();
