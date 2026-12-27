(() => {
  const api = 'https://carburant-proxy.emilienzabukovec09.workers.dev/plus/contest/';
  const form = document.getElementById('participation');
  const heading = document.getElementById('inscriptions');
  const calendar = document.getElementById('calendrier');
  const feedback = document.getElementById('retour');
  const button = form.querySelector('button');
  const label = button.textContent;
  const retry = document.getElementById('retry-status');
  const calendarText = calendar.textContent;
  retry.addEventListener('click', load);
  const format = new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'long', timeStyle: 'short', timeZone: 'Europe/Paris',
  });

  const ig = document.getElementById('contest-instagram');
  const remember = document.getElementById('remember-ig');
  const key = 'cr_concours_instagram_v1';
  const handle = /^@?[a-z0-9._]{1,30}$/i;

  ig.addEventListener('paste', event => {
    const value = event.clipboardData?.getData('text/plain')?.trim();
    if (!value) return;
    if (handle.test(value)) {
      event.preventDefault();
      ig.value = value;
      ig.setCustomValidity('');
      return;
    }
    const match = value.match(/^(?:https?:\/\/)?(?:www\.|m\.)?instagram\.com\/([a-z0-9._]{1,30})\/?(?:[?#].*)?$/i);
    event.preventDefault();
    if (!match || /^(?:p|reels?|stories|explore|accounts|direct|share|tv|about|developer|help|\.+)$/i.test(match[1])) {
      ig.setCustomValidity('Colle ton pseudo ou le lien de ton profil Instagram.');
      ig.reportValidity();
      return;
    }
    ig.value = '@' + match[1];
    ig.setCustomValidity('');
  });
  ig.addEventListener('input', () => ig.setCustomValidity(''));
  remember.addEventListener('change', () => {
    if (!remember.checked) {
      try { localStorage.removeItem(key); } catch {}
    }
  });
  function restore() {
    try {
      const saved = localStorage.getItem(key);
      if (saved && handle.test(saved) && !ig.value) {
        ig.value = saved;
        remember.checked = true;
      }
    } catch { remember.parentElement.hidden = true; }
  }

  function show(message) {
    feedback.textContent = message;
    feedback.hidden = false;
  }

  async function post(action, data = {}) {
    const headers = {'Content-Type': 'application/json'};
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(api + action, {method: 'POST', headers, body: JSON.stringify(data), signal: controller.signal});
      return {ok: response.ok, status: response.status, data: response.status === 429 ? {} : await response.json()};
    } finally {
      clearTimeout(timer);
    }
  }

  async function load() {
    retry.hidden = true;
    calendar.textContent = calendarText;
    heading.textContent = 'Vérification des inscriptions…';
    try {
      const response = await post('status');
      const edition = response.data;
      if (!response.ok || typeof edition?.open !== 'boolean' || (edition.open && !Number.isFinite(edition.closesAt))) throw Error();
      heading.textContent = 'Inscriptions fermées';
      if (!edition.open) {
        if (Number.isFinite(edition.opensAt) && edition.opensAt > Date.now()) {
          calendar.textContent = 'Prochaine ouverture le ' + format.format(edition.opensAt) + ' (heure de Paris).';
        }
        return;
      }
      heading.textContent = 'Inscriptions ouvertes';
      calendar.textContent = 'Clôture le ' + format.format(edition.closesAt) + ' (heure de Paris).';
      restore();
      form.hidden = false;
    } catch {
      heading.textContent = 'Vérification impossible';
      calendar.textContent = 'Impossible de vérifier si le concours est ouvert. Réessaie dans un instant.';
      retry.hidden = false;
    }
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (form.hidden || button.disabled) return;
    feedback.hidden = true;
    button.disabled = true;
    button.textContent = 'Inscription en cours…';
    try {
      const {email, name, instagram, follows} = form.elements;
      const pseudo = instagram.value.trim();
      const save = remember.checked;
      const response = await post('enter', {
        email: email.value, name: name.value, instagram: pseudo, follows: follows.checked,
      });
      const result = response.data;
      if (response.ok && result.registered === true) {
        if (save && remember.checked && handle.test(pseudo)) {
          try { localStorage.setItem(key, pseudo); } catch {}
        }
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
      button.textContent = label;
      button.disabled = false;
    }
  });

  load();
})();
