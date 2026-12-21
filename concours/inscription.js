(() => {
  const api = 'https://carburant-proxy.emilienzabukovec09.workers.dev/plus/contest/';
  const form = document.getElementById('participation');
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

  function post(action, data = {}) {
    const headers = {'Content-Type': 'application/json'};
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
      form.hidden = false;
    } catch {
      // The public page keeps its default closed state if the service is unreachable.
    }
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    button.disabled = true;
    try {
      const {email, name, instagram, follows} = form.elements;
      const response = await post('enter', {
        email: email.value, name: name.value, instagram: instagram.value, follows: follows.checked,
      });
      const result = await response.json();
      if (response.ok && result.registered === true) {
        form.hidden = true;
        show('Ta demande de participation est prise en compte. Ton abonnement Instagram sera vérifié avant le tirage.');
      } else if (result.error === 'contest_closed') {
        form.hidden = true;
        heading.textContent = 'Inscriptions fermées';
        calendar.textContent = 'Les inscriptions de cette édition sont terminées.';
        show('Le concours est clôturé.');
      } else if (result.error === 'contest_invalid') {
        show('Vérifie ton e-mail, ton pseudo public, ton @Instagram et la case d’abonnement.');
      } else if (response.status === 429) {
        show('Trop de tentatives. Réessaie dans un moment.');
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
