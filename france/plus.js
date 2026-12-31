(function () {
  function init() {
    if (typeof window.crRegisterPlus !== 'function') return;

    const dialog = document.createElement('section');
    dialog.className = 'cr-plus';
    dialog.setAttribute('aria-labelledby', 'crPlusTitle');
    dialog.innerHTML = `
      <div class="cr-plus-card">
        <p data-plus-status>Chargement de ton compte…</p>
        <p data-plus-subscription hidden></p>
        <p data-plus-wait role="status" hidden><span class="cr-plus-spinner" aria-hidden="true"></span>Vérification de ton abonnement…</p>
        <div class="cr-plus-actions">
          <button type="button" class="cr-plus-small" data-plus-portal hidden>Gérer mon abonnement de test</button>
          <button type="button" class="cr-plus-small" data-plus-code-toggle aria-expanded="false">J’ai un code</button>
        </div>
        <form hidden>
          <label for="crPlusCode">Code Plus</label>
          <input id="crPlusCode" name="code" maxlength="64" required spellcheck="false" autocapitalize="characters" autocomplete="off">
          <button type="button" class="cr-plus-small" data-plus-copy hidden>Copier mon code</button>
          <button type="submit">Vérifier le code</button>
          <button type="button" data-plus-confirm hidden>Activer le code</button>
        </form>
      </div>
      <button type="button" data-plus-login hidden>Me connecter</button>
      <p data-plus-message role="status" aria-live="polite"></p>
      <section class="cr-plus-card" data-plus-billing hidden aria-labelledby="crPlusPlansTitle">
        <h3 id="crPlusPlansTitle">Les offres Plus</h3>
        <p class="cr-plus-note">Toutes les fonctionnalités incluses. Abonnement renouvelable, résiliable depuis ton compte. Offres de test Stripe.</p>
        <div class="cr-plus-offers">
          <article>
            <h4>Mensuel</h4>
            <p class="cr-plus-price"><strong data-plus-price="month"></strong> <span>/ mois</span></p>
            <button type="button" data-plus-plan="month">Choisir l’offre mensuelle</button>
          </article>
          <article class="cr-plus-annual">
            <h4>Annuel</h4>
            <span class="cr-plus-saving"></span>
            <p class="cr-plus-price"><strong data-plus-price="year"></strong> <span>/ an</span></p>
            <button type="button" data-plus-plan="year">Choisir l’offre annuelle</button>
          </article>
        </div>
      </section>
    `;
    const select = selector => dialog.querySelector(selector);
    const giftLink = location.hash.match(/^#(cadeau|copier-cadeau)=([0-9A-F]{4}(?:-[0-9A-F]{4}){5})$/);
    let linkedGift = giftLink?.[2];
    if (giftLink) history.replaceState(history.state, '', location.pathname + location.search);
    const copyGift = select('[data-plus-copy]');
    const form = select('#crPlusCode').form;
    const code = select('#crPlusCode');
    const status = select('[data-plus-status]');
    const message = select('[data-plus-message]');
    const confirm = select('[data-plus-confirm]');
    const login = select('[data-plus-login]');
    const toggle = select('[data-plus-code-toggle]');
    const billing = select('[data-plus-billing]');
    const portal = select('[data-plus-portal]');
    const subscription = select('[data-plus-subscription]');
    const waiting = select('[data-plus-wait]');
    const plans = dialog.querySelectorAll('[data-plus-plan]');
    const headerCredits = document.getElementById('crHeaderCredits');
    const headerCount = document.getElementById('crHeaderCreditCount');
    const artwork = {
      coins: '<ellipse cx="9" cy="6" rx="6" ry="3"/><path d="M3 6v8c0 2 3 3 6 3m-6-7c0 2 3 3 6 3"/><ellipse cx="16" cy="13" rx="5" ry="3"/><path d="M11 13v5c0 4 10 4 10 0v-5"/>',
      gift: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M5 12v9h14v-9M12 8v13M12 8C2 8 6 0 12 8c6-8 10 0 0 0"/>',
      play: '<circle cx="12" cy="12" r="10"/><path d="m10 8 6 4-6 4z"/>',
      crown: '<path d="m3 6 5 5 4-8 4 8 5-5-2 13H5z"/>',
      check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
      route: '<circle cx="5" cy="5" r="2"/><circle cx="19" cy="19" r="2"/><path d="M7 5h9a4 4 0 0 1 0 8H8a3 3 0 0 0 0 6h9"/>',
      chart: '<path d="M3 3v18h18M7 16v-5m5 5V6m5 10V9"/>',
      location: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3"/>',
      tick: '<path d="m5 12 4 4L19 6"/>',
      trash: '<path d="M4 6h16m-14 0 1 14h10l1-14M9 6V3h6v3m-5 4v6m4-6v6"/>',
      pause: '<path d="M9 5v14m6-14v14"/>',
    };
    const icon = (name, size = 24) => artwork[name]
      ? '<svg aria-hidden="true" width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + artwork[name] + '</svg>'
      : ic(name, size + 'px');
    const makePage = (name, title, content) => {
      const page = document.createElement('main');
      page.id = 'page-' + name;
      page.className = 'page cr-money-page';
      page.innerHTML = '<div class="cr-money-inner"><div class="cr-money-row"><button type="button" class="cr-money-back" aria-label="Retour">' +
        icon('back', 20) + '</button>' + title + '</div>' + content + '</div>';
      document.querySelector('.nav-bar').after(page);
      page.querySelector('.cr-money-back').addEventListener('click', goBack);
      return page;
    };
    const creditPage = makePage('credits', '<h1>Mes crédits</h1>', `
      <div class="cr-money-hero">${icon('coins', 48)}<strong data-credit-number>—</strong><span>Crédits disponibles</span></div>
      <div data-credit-actions>
        <button type="button" data-plus-claim hidden>${icon('gift')} Réclamer 1 crédit gratuitement</button>
        <div class="cr-money-cooldown" hidden>Nouveau crédit gratuit dans<strong>24:00:00</strong></div>
        <section class="cr-money-panel cr-money-ad" hidden>
          <button class="cr-money-ad-button" type="button"><span class="cr-money-circle">${icon('play')}</span>
            <span>Regarder une publicité<br><small>+1 crédit gratuit</small></span><span aria-hidden="true">›</span>
          </button><hr>
          <div class="cr-money-row"><small>Publicités disponibles</small><span data-ad-remaining></span></div>
          <div class="cr-money-bar"><div></div></div><small data-ad-clock hidden></small>
        </section>
      </div>
      <p class="cr-money-notice">Les crédits donnent accès aux fonctionnalités avancées. Ils ne sont pas de l’argent.</p>
      <p class="cr-money-notice" data-credit-message role="status"></p>
      <div class="cr-money-bottom">
        <button type="button" class="cr-money-outline" data-credit-plus>${icon('crown')} Passer à CarburantRadar Plus ›</button>
        <section class="cr-money-panel cr-credit-plan" data-credit-plan aria-label="CarburantRadar Plus" hidden>
          <div class="cr-credit-plan-summary">
            <span class="cr-money-circle">${icon('crown')}</span>
            <div><strong>CarburantRadar Plus</strong><small>Ton abonnement est actif</small></div>
            <span class="cr-credit-plan-check">${icon('check', 20)}</span>
          </div>
          <button type="button" class="cr-money-outline" data-credit-manage>Gérer mon abonnement</button>
        </section>
      </div>`);
    const plusPage = makePage('plus', '', `
      <div class="cr-money-hero cr-money-plus-hero">${icon('crown', 48)}
        <h1 id="crPlusTitle">CarburantRadar <span>Plus</span></h1><p>Profite pleinement de CarburantRadar.</p>
      </div><ul class="cr-money-advantages"></ul>`);
    const alertsPage = makePage('alertes-plus', '<h1>Mes alertes</h1>', `
      <p class="cr-money-notice" data-alert-preview hidden>Les notifications sont désactivées en préproduction.</p>
      <p class="cr-alert-message" data-alert-message role="status" aria-live="polite"></p>
      <div class="cr-alert-layout" data-plus-alerts hidden>
        <form class="cr-money-panel cr-alert-form" data-plus-alert-form aria-labelledby="crAlertTitle">
          <div class="cr-alert-intro"><span class="cr-money-circle">${icon('bell', 17)}</span><div>
            <h2 id="crAlertTitle" tabindex="-1">Nouvelle alerte</h2><p>Sois informé lorsque les prix baissent.</p>
          </div></div>
          <div>
            <label class="cr-alert-select-label" for="crAlertPlace">Lieu à surveiller</label>
            <select id="crAlertPlace" name="place" data-cr-select>
              <option value="position">Ma position</option>
              <option value="address">Choisir une adresse</option>
            </select>
            <div class="cr-alert-address" hidden>
              <label class="cr-alert-visually-hidden" for="crAlertAddress">Adresse à surveiller</label>
              <input id="crAlertAddress" type="text" role="combobox" aria-autocomplete="list" aria-expanded="false"
                aria-controls="crAlertSuggestions" autocomplete="off" placeholder="Ex. 10 rue de Paris, Vincennes">
              <ul id="crAlertSuggestions" role="listbox" aria-label="Suggestions d’adresse" hidden></ul>
              <p data-alert-address-message role="status" aria-live="polite"></p>
            </div>
          </div>
          <div class="cr-alert-parameters">
            <div><label class="cr-alert-select-label" for="crAlertFuel">Carburant</label>
              <select id="crAlertFuel" name="carburant" data-cr-select>
                ${Object.entries(FL).map(([fuel, label]) => '<option value="' + fuel + '">' + label + '</option>').join('')}
              </select>
            </div>
            <div><label class="cr-alert-select-label" for="crAlertRadius">Rayon</label>
              <select id="crAlertRadius" name="rayon" data-cr-select>
                ${[5, 10, 20, 50].map(radius => '<option value="' + radius + '">' + radius + ' km</option>').join('')}
              </select>
            </div>
          </div>
          <div class="cr-alert-threshold">
            <div><label for="crPlusAlertThreshold">Baisse par rapport à la moyenne</label><output for="crPlusAlertThreshold" data-alert-threshold>3 %</output></div>
            <input type="range" id="crPlusAlertThreshold" name="seuil" min="1" max="6" step="1" value="3" aria-describedby="crAlertThresholdDetail">
            <div class="cr-alert-range-labels" aria-hidden="true"><span>1 %</span><span>6 %</span></div>
            <p id="crAlertThresholdDetail"></p>
          </div>
          <button type="submit" class="cr-alert-submit" data-plus-add-alert>${icon('bell', 16)}<span>Activer l’alerte</span>
            <small data-alert-cost>${icon('coins', 15)} 1 crédit</small>
          </button>
          <button type="button" class="cr-alert-cancel" data-plus-cancel-edit hidden>Annuler la modification</button>
        </form>
        <section class="cr-alert-saved" aria-labelledby="crAlertSavedTitle" hidden>
          <h2 id="crAlertSavedTitle">Alertes enregistrées</h2>
          <ul data-plus-alert-list></ul>
        </section>
      </div>`);
    const alertSection = alertsPage.querySelector('[data-plus-alerts]');
    const creditsMessage = creditPage.querySelector('[data-credit-message]');
    const alertsMessage = alertsPage.querySelector('[data-alert-message]');
    const creditNumber = creditPage.querySelector('[data-credit-number]');
    const claim = creditPage.querySelector('[data-plus-claim]');
    const countdown = creditPage.querySelector('.cr-money-cooldown');
    const rewards = creditPage.querySelector('.cr-money-ad');
    const watch = rewards.querySelector('button');
    const adRemaining = rewards.querySelector('[data-ad-remaining]');
    const adClock = rewards.querySelector('[data-ad-clock]');
    const adBar = rewards.querySelector('.cr-money-bar > div');
    const adDialog = document.createElement('dialog');
    adDialog.className = 'cr-credit-confirm cr-ad-dialog';
    adDialog.setAttribute('aria-labelledby', 'crAdTitle');
    adDialog.innerHTML = '<h2 id="crAdTitle">Publicité de démonstration</h2><p>Termine la simulation pour obtenir 1 crédit de préproduction.</p>' +
      '<label><input type="checkbox" data-plus-no-ad> Simuler une annonce indisponible</label>' +
      '<p data-plus-reward-message role="status"></p><button type="button" data-plus-start>Simuler la récompense</button>' +
      '<button type="button" data-plus-skip>Plus tard</button>';
    document.body.append(adDialog);
    const adUnavailable = adDialog.querySelector('[data-plus-no-ad]');
    const startAd = adDialog.querySelector('[data-plus-start]');
    const skipAd = adDialog.querySelector('[data-plus-skip]');
    const rewardMessage = adDialog.querySelector('[data-plus-reward-message]');
    const advantages = plusPage.querySelector('.cr-money-advantages');
    billing.querySelector('h3').remove();
    billing.querySelector('.cr-plus-note').remove();
    billing.insertAdjacentHTML('beforeend', '<p class="cr-money-notice"><span data-plus-test-notice>Offres Stripe de test. </span>Renouvellement automatique. Résiliable à tout moment, avec accès jusqu’à la fin de la période payée.</p>');
    plusPage.querySelector('.cr-money-inner').append(dialog);
    dialog.prepend(billing);
    const alertsLogin = login.cloneNode(true);
    alertsPage.querySelector('.cr-money-inner').append(alertsLogin);
    headerCredits.hidden = !!window.CR_FREE_ACCESS;
    if (window.CR_FREE_ACCESS) {
      plusPage.querySelector('h1').textContent = 'Codes cadeaux';
      plusPage.querySelector('.cr-money-plus-hero p').textContent = 'Vérifie ton code avant de l’activer.';
      advantages.hidden = true;
      billing.remove();
      creditPage.remove();
    }
    headerCredits.addEventListener('click', () => openMoney('credits'));
    const upgradeCreditPlan = creditPage.querySelector('[data-credit-plus]');
    const activeCreditPlan = creditPage.querySelector('[data-credit-plan]');
    upgradeCreditPlan.addEventListener('click', () => openMoney('plus'));
    activeCreditPlan.querySelector('[data-credit-manage]').addEventListener('click', () => openMoney('plus'));
    function showCreditPlan(plus) {
      upgradeCreditPlan.hidden = !!plus?.active;
      activeCreditPlan.hidden = !plus?.active;
    }
    const moneyPages = ['credits', 'plus', 'alertes-plus'];
    let returnStack = [];
    function openMoney(name, menu) {
      if (window.CR_FREE_ACCESS && name === 'credits') return;
      const current = pageActuelle();
      if (current === name && !menu) return;
      if (!moneyPages.includes(current)) returnStack = [];
      if (current !== name || menu) returnStack.push({page: current, menu});
      closeMenu();
      showPage(name);
      document.querySelector('#page-' + name + ' .cr-money-back').focus({preventScroll: true});
    }
    function goBack() {
      const previous = returnStack.pop() || {page: 'radar'};
      showPage(previous.page);
      if (previous.menu) openMenu(previous.menu === true ? undefined : previous.menu);
    }
    function currentMessage(text) {
      const page = pageActuelle();
      const target = page === 'credits' ? creditsMessage : page === 'alertes-plus' ? alertsMessage : message;
      target.textContent = text;
    }

    const creditDialog = document.createElement('dialog');
    creditDialog.className = 'cr-credit-confirm';
    creditDialog.setAttribute('aria-labelledby', 'crCreditConfirmTitle');
    creditDialog.setAttribute('aria-describedby', 'crCreditConfirmDetail');
    creditDialog.innerHTML = `
      <form method="dialog">
        <div class="cr-money-circle" data-credit-icon></div>
        <h2 id="crCreditConfirmTitle"></h2>
        <p id="crCreditConfirmDetail"></p>
        <div class="cr-credit-cost">${icon('coins')} <span></span></div>
        <small data-credit-summary></small>
        <div class="cr-credit-actions">
          <button type="submit" value="use"></button>
          <button type="submit" value="later" autofocus>Plus tard</button>
        </div>
      </form>`;
    document.body.append(creditDialog);
    let creditAnswer;
    creditDialog.addEventListener('close', () => {
      const answer = creditAnswer;
      creditAnswer = undefined;
      answer?.(creditDialog.returnValue === 'use');
      if (creditDialog.returnValue === 'credits') openMoney('credits');
    });
    function askCredit(state, count, title, detail, feature) {
      if (window.CR_FREE_ACCESS || state.plus.active || count === 0) return Promise.resolve(true);
      if (creditAnswer) return Promise.resolve(false);
      const remaining = state.credits - count;
      creditDialog.querySelector('h2').textContent = title;
      creditDialog.querySelector('#crCreditConfirmDetail').textContent = detail;
      creditDialog.querySelector('[data-credit-icon]').innerHTML = icon(feature);
      creditDialog.querySelector('.cr-credit-cost span').textContent = count + (count === 1 ? ' crédit' : ' crédits');
      creditDialog.querySelector('[data-credit-summary]').textContent = remaining < 0
        ? 'Tu peux obtenir des crédits gratuitement.'
        : 'Il te restera ' + remaining + (remaining <= 1 ? ' crédit.' : ' crédits.');
      const use = creditDialog.querySelector('.cr-credit-actions button');
      use.textContent = remaining < 0 ? 'Obtenir des crédits gratuits' : 'Utiliser ' + count + (count === 1 ? ' crédit' : ' crédits');
      use.value = remaining < 0 ? 'credits' : 'use';
      creditDialog.returnValue = '';
      creditDialog.showModal();
      return new Promise(resolve => { creditAnswer = resolve; });
    }
    let stopAd;
    let rewardRun = 0;
    let tripComparison;
    let analysisState;
    let panelRun = 0;
    const back = new URL(location.href);
    let billingReturn = back.searchParams.get('plus');
    const errors = {
      account_required: 'Ouvre Menu, puis Mon compte pour te connecter.',
      code_invalid: 'Ce code est introuvable. Vérifie la saisie.',
      code_used: 'Tu as déjà activé ce code.',
      code_expired: 'Ce code a expiré.',
      code_used_up: 'Toutes les utilisations de ce code ont été prises.',
      plus_lifetime_already_active: 'Tu as déjà le Plus à vie.',
      plus_already_active: 'Ton accès Plus est déjà actif.',
      stripe_subscription_pending: 'Stripe a déjà un abonnement pour ce compte. Vérification en cours.',
      checkout_other_plan_pending: 'Un autre paiement est déjà en cours. Tu peux reprendre la même offre.',
      credits_insufficient: 'Ton solde de crédits est insuffisant.',
      confirmation_required: 'Ton accès a changé. Relance l’action pour vérifier les crédits nécessaires.',
      reward_limit: 'La limite des publicités est atteinte.',
      analysis_unavailable: 'L’analyse détaillée est indisponible pour le moment.',
      extra_alert_invalid: 'Vérifie le lieu et les réglages de ton alerte.',
      extra_alert_limit: 'Ton compte a atteint la limite de 12 alertes.',
      extra_alert_unavailable: 'Les alertes sont indisponibles pour le moment.',
      extra_alert_duplicate: 'Une alerte identique existe déjà.',
      extra_alert_missing: 'Cette alerte a déjà été supprimée.',
      advanced_no_data: 'Pas assez de données pour afficher ce résultat.',
      advanced_service_unavailable: 'Les données sont indisponibles.',
      advanced_in_progress: 'Un calcul détaillé est déjà en cours.',
    };
    let busy = false;
    let checked = '';
    let testBilling = false;
    const euro = new Intl.NumberFormat('fr-FR', {style: 'currency', currency: 'EUR', minimumFractionDigits: 0});
    const percent = new Intl.NumberFormat('fr-FR', {maximumFractionDigits: 2});
    const formatPrice = cents => euro.format(cents / 100);
    const monthPrice = billing.querySelector('[data-plus-price=month]');
    const yearPrice = billing.querySelector('[data-plus-price=year]');
    const savings = billing.querySelector('.cr-plus-saving');

    function showState(data) {
      const {credits, plus} = data;
      const subscriptionInfo = data.billing?.subscription;
      testBilling = data.billing?.test === true;
      const amounts = data.billing?.amounts ?? (testBilling ? {month: 100, year: 1000} : null);
      const billingAvailable = typeof data.billing?.test === 'boolean' &&
        Number.isSafeInteger(amounts?.month) && amounts.month > 0 &&
        Number.isSafeInteger(amounts?.year) && amounts.year > 0;
      if (billingAvailable) {
        monthPrice.textContent = formatPrice(amounts.month);
        yearPrice.textContent = formatPrice(amounts.year);
        const discount = 100 * (1 - amounts.year / (12 * amounts.month));
        savings.hidden = discount <= 0;
        savings.textContent = discount > 0 ? '−' + percent.format(discount) + ' %' : '';
      }
      billing.querySelector('[data-plus-test-notice]').hidden = !testBilling;
      portal.textContent = testBilling ? 'Gérer mon abonnement de test' : 'Gérer mon abonnement';
      status.textContent = !getToken() ? 'Crédits invités sur cet appareil.' : plus.lifetime ? 'Ton accès Plus est actif à vie.'
        : plus.active ? 'Ton accès Plus est actif jusqu’au ' + date(plus.until) + '.'
        : !waiting.hidden ? 'Confirmation Stripe en cours'
        : 'Accès gratuit et illimité.';
      subscription.hidden = !subscriptionInfo?.plan || subscriptionInfo.status === 'canceled';
      if (!subscription.hidden) {
        const plan = subscriptionInfo.plan === 'year' ? 'Offre annuelle' : 'Offre mensuelle';
        const period = subscriptionInfo.plan === 'year' ? 'an' : 'mois';
        const price = billingAvailable ? ' · ' + formatPrice(amounts[subscriptionInfo.plan]) + '/' + period : '';
        const paid = subscriptionInfo.paidUntil > Date.now();
        const next = subscriptionInfo.cancelAtPeriodEnd ? 'Fin de l’abonnement le ' : 'Prochain renouvellement le ';
        subscription.textContent = plan + price + (testBilling ? ' · Test' : '') +
          (subscriptionInfo.status === 'active' && paid && subscriptionInfo.periodEnd ? ' · ' + next + date(subscriptionInfo.periodEnd)
            : ' · Paiement en attente');
      }
      creditNumber.textContent = String(credits);
      renderClocks();
      billing.hidden = !billingAvailable || plus.active || !data.billing?.canCheckout || !waiting.hidden;
      portal.hidden = !billingAvailable || !data.billing.hasCustomer;
      analysisState = data.analysis ? {token: getToken(), expires: data.analysis.expires,
        plusUntil: plus.until, lifetime: plus.lifetime} : null;
      alertSection.hidden = !Array.isArray(data.alerts);
      alertsPage.querySelector('[data-alert-preview]').hidden = !data.alertsPreview;
      if (!alertSection.hidden) renderAlerts(data);
      if (alertSection.hidden && pageActuelle() === 'alertes-plus') {
        currentMessage('Les alertes sont indisponibles pour le moment.');
      }
      if (!window.CR_FREE_ACCESS && (data.analysis || data.trip || data.alerts || data.radar)) {
        const lines = [
          data.radar && 'Recherches Radar illimitées',
          data.analysis && 'Analyses détaillées illimitées',
          data.trip && 'Trajets et comparaisons illimités',
          Array.isArray(data.alerts) && 'Activation des alertes incluse',
          'Aucun crédit nécessaire pour les avantages Plus',
        ].filter(Boolean);
        if (advantages.textContent !== lines.join('')) {
          advantages.replaceChildren(...lines.map(line => {
            const item = document.createElement('li');
            item.innerHTML = icon('check');
            item.append(line);
            return item;
          }));
        }
      }
    }

    function date(timestamp) {
      return new Intl.DateTimeFormat('fr-FR', {dateStyle: 'long', timeZone: 'Europe/Paris'}).format(timestamp);
    }

    let observedToken;
    let accountState;
    let accountClock = {server: 0, local: 0};
    let balanceRevision = 0;
    let headerRefresh;
    function showHeader(credits) {
      headerCount.textContent = Number.isSafeInteger(credits) ? String(credits) : '—';
      headerCredits.setAttribute('aria-label', Number.isSafeInteger(credits)
        ? 'Crédits disponibles : ' + credits : 'Ouvrir les crédits');
    }
    function clockText(ms) {
      const seconds = Math.max(0, Math.ceil(ms / 1000));
      return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
        .map(value => String(value).padStart(2, '0')).join(':');
    }
    function renderClocks() {
      const state = accountState;
      if (!state) return;
      const now = accountClock.server + (performance.now() - accountClock.local);
      const waiting = Number.isFinite(state.nextClaimAt) && state.nextClaimAt > now;
      claim.hidden = waiting;
      claim.disabled = busy;
      countdown.hidden = !waiting;
      if (waiting) countdown.querySelector('strong').textContent = clockText(state.nextClaimAt - now);
      const ad = state.rewards;
      rewards.hidden = ad?.mode !== 'simulation';
      if (rewards.hidden) return;
      adRemaining.textContent = ad.remaining + '/' + ad.limit;
      adBar.style.width = (100 * ad.remaining / ad.limit) + '%';
      watch.disabled = ad.remaining === 0 || adDialog.open;
      adClock.hidden = ad.remaining !== 0;
      if (!adClock.hidden) {
        adClock.textContent = 'Nouvelle publicité dans ' + clockText(ad.nextAt - now);
        if (ad.nextAt <= now && Date.now() >= nextAdCheck) {
          nextAdCheck = Date.now() + 5000;
          refreshHeader(true);
        }
      }
    }
    let nextAdCheck = 0;
    setInterval(() => { if (pageActuelle() === 'credits') renderClocks(); }, 1000);
    async function requestPlus(action, token, data = {}, timeout = 10000) {
      const revision = balanceRevision;
      const response = await fetch(PROXY + '/plus/' + action, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Authorization: 'Bearer ' + token},
        body: JSON.stringify(data),
        signal: AbortSignal.timeout(timeout),
      });
      const payload = await response.json();
      if (!response.ok) throw Object.assign(new Error(payload.error), {status: response.status});
      if (token === window.crCreditIdentity.current() && Number.isSafeInteger(payload.credits) && payload.plus) {
        const inquiry = action === 'status' || action === 'trip/available';
        if (!inquiry) balanceRevision++;
        const serverTime = payload.serverTime ?? Date.now();
        const entry = payload.history?.[0]?.id || 0;
        const previousEntry = accountState?.history?.[0]?.id || 0;
        const isCurrent = entry > previousEntry || (entry === previousEntry && serverTime >= accountClock.server);
        if (!accountState || (isCurrent && (!inquiry || revision === balanceRevision || entry > previousEntry))) {
          accountState = payload;
          accountClock = {server: serverTime, local: performance.now()};
          showHeader(payload.credits);
          creditNumber.textContent = String(payload.credits);
          showCreditPlan(payload.plus);
          if (pageActuelle() === 'credits') renderClocks();
          window.dispatchEvent(new CustomEvent('cr-plus-state', {detail: payload}));
        } else if (accountState) {
          return {...accountState, result: payload.result, results: payload.results,
            claimed: payload.claimed, rewarded: payload.rewarded};
        }
      }
      return payload;
    }

    function refreshHeader(force = false) {
      const token = window.crCreditIdentity.current();
      if (token !== observedToken) {
        if (observedToken && window.CR_PLUS_PREVIEW) {
          document.getElementById('crTripAlternatives')?.dispatchEvent(new Event('cr-trip-reset'));
          document.getElementById('trajetResult')?.replaceChildren();
        }
        observedToken = token;
        accountState = undefined;
        alertRetry = undefined;
        showAlertForm();
        balanceRevision++;
        showHeader();
        showCreditPlan();
        creditNumber.textContent = '—';
        claim.hidden = true;
        countdown.hidden = true;
        rewards.hidden = true;
        if (creditDialog.open) creditDialog.close('later');
        window.dispatchEvent(new CustomEvent('cr-plus-state', {detail: null}));
      }
      if (!token || !force || headerRefresh?.token === token) return;
      const task = {token};
      headerRefresh = task;
      void requestPlus('status', token).catch(error => {
        if (error.status === 401 && token === window.crCreditIdentity.current()) showHeader();
      }).finally(() => { if (headerRefresh === task) headerRefresh = undefined; });
    }
    window.addEventListener('cr-account-updated', () => refreshHeader(window.crCreditIdentity.current() !== observedToken));
    window.addEventListener('storage', event => {
      if (event.key === CR_TOKEN_KEY) refreshHeader(true);
    });

    async function act(action, data = {}) {
      if (busy) return null;
      const currentToken = () => action === 'claim' ? window.crCreditIdentity.current() : getToken();
      const token = currentToken();
      if (!token) {
        status.textContent = errors.account_required;
        currentMessage(errors.account_required);
        login.hidden = false;
        return null;
      }
      busy = true;
      const run = panelRun;
      dialog.setAttribute('aria-busy', 'true');
      currentMessage('');
      try {
        const payload = await requestPlus(action, token, data, action === 'analysis' ? 35000 : 10000);
        if (token !== currentToken() || run !== panelRun) return null;
        return payload;
      } catch (error) {
        if (token === currentToken() && run === panelRun) {
          if (error.status === 401) login.hidden = false;
          currentMessage(errors[error.message] || 'Le service Plus est indisponible. Réessaie dans un instant.');
          if (action === 'status') status.textContent = 'Solde indisponible.';
          if (action === 'checkout' && ['plus_already_active', 'stripe_subscription_pending'].includes(error.message)) {
            void refreshStatus('retour');
          }
        }
        return null;
      } finally {
        busy = false;
        if (pageActuelle() === 'credits') renderClocks();
        dialog.removeAttribute('aria-busy');
      }
    }

    function clearPreview() {
      checked = '';
      confirm.hidden = true;
      message.textContent = '';
    }

    code.addEventListener('input', clearPreview);
    toggle.addEventListener('click', () => {
      form.hidden = !form.hidden;
      toggle.setAttribute('aria-expanded', String(!form.hidden));
      clearPreview();
      if (!form.hidden) code.focus();
    });
    watch.addEventListener('click', () => {
      if (adDialog.open) return;
      rewardMessage.textContent = '';
      startAd.hidden = skipAd.hidden = false;
      startAd.disabled = false;
      skipAd.textContent = 'Plus tard';
      adUnavailable.checked = false;
      adDialog.showModal();
      renderClocks();
    });
    skipAd.addEventListener('click', () => adDialog.close());
    adDialog.addEventListener('close', () => {
      rewardRun++;
      stopAd?.();
      stopAd = undefined;
      if (pageActuelle() === 'credits') renderClocks();
    });
    startAd.addEventListener('click', async () => {
      if (startAd.disabled) return;
      const run = ++rewardRun;
      const token = getToken();
      const current = () => run === rewardRun && adDialog.open && getToken() === token;
      const available = !adUnavailable.checked;
      startAd.disabled = true;
      skipAd.textContent = 'Fermer la publicité';
      rewardMessage.textContent = 'Préparation de la publicité de démonstration…';
      try {
        const {watchRewarded, simulatedTag} = await import('./plus-rewarded.mjs');
        const session = available ? await requestPlus('simulation/start', token) : null;
        if (!current()) return;
        stopAd = watchRewarded(simulatedTag(available), '/simulation/rewarded', {
          ready(play) {
            if (!current()) return stopAd?.();
            rewardMessage.textContent = 'Publicité de démonstration en cours…';
            play();
          },
          granted() {},
          async end(reason) {
            if (!current()) return;
            if (reason !== 'complete') {
              rewardMessage.textContent = 'Aucune publicité disponible pour le moment.';
              startAd.disabled = false;
              return;
            }
            skipAd.disabled = true;
            try {
              const data = await requestPlus('simulation/finish', token, {id: session.id});
              if (current()) {
                showState(data);
                if (data.rewarded) currentMessage('1 crédit de préproduction ajouté.');
              }
            } catch (error) {
              if (current()) currentMessage(errors[error.message] || 'Récompense indisponible.');
              refreshHeader(true);
            } finally {
              skipAd.disabled = false;
              if (current()) adDialog.close();
            }
          },
        });
      } catch (error) {
        if (!current()) return;
        rewardMessage.textContent = errors[error.message] || 'Aucune publicité disponible pour le moment.';
        startAd.disabled = false;
        refreshHeader(true);
      }
    });
    function resetReward() {
      if (adDialog.open) adDialog.close();
    }
    async function openBilling(action, fields, host) {
      const session = await act(action, fields);
      if (!session) return;
      const target = URL.canParse(session.url) ? new URL(session.url) : null;
      if (target?.origin === 'https://' + host) window.location.assign(target.href);
      else message.textContent = 'Le lien Stripe est indisponible.';
    }
    plans.forEach(button => button.addEventListener('click', () =>
      openBilling('checkout', {plan: button.dataset.plusPlan}, 'checkout.stripe.com')));
    portal.addEventListener('click', () => openBilling('portal', {}, 'billing.stripe.com'));
    [login, alertsLogin].forEach(button => button.addEventListener('click', () => openMenu('compte')));
    claim.addEventListener('click', async () => {
      if (busy) return;
      claim.disabled = true;
      const data = await act('claim');
      if (!data) {
        renderClocks();
        return;
      }
      showState(data);
      currentMessage(data.claimed ? '1 crédit gratuit ajouté.' : '');
    });
    copyGift.addEventListener('click', async () => {
      if (!linkedGift) return;
      try {
        await navigator.clipboard.writeText(linkedGift);
        message.textContent = 'Code copié.';
      } catch {
        code.focus();
        code.select();
        message.textContent = 'Le code est sélectionné. Copie-le depuis le menu de ton appareil.';
      }
    });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (busy) return;
      clearPreview();
      const value = code.value.trim();
      const gift = await act('preview', {code: value});
      if (!gift || form.hidden || code.value.trim() !== value) return;
      checked = value;
      confirm.hidden = false;
      message.textContent = gift.lifetime ? 'Ce code te donne le Plus à vie.'
        : 'Ce code ajoute ' + gift.months + ' mois de Plus, jusqu’au ' + date(gift.until) + '.';
    });
    confirm.addEventListener('click', async () => {
      if (!checked || checked !== code.value.trim() || busy) return;
      const data = await act('redeem', {code: checked});
      checked = '';
      confirm.hidden = true;
      if (!data) return;
      linkedGift = undefined;
      copyGift.hidden = true;
      code.value = '';
      showState(data);
      message.textContent = 'Ton accès Plus est activé.';
    });

    let statusRefresh;
    function refreshStatus(returned) {
      if (statusRefresh) return statusRefresh;
      const onCredits = pageActuelle() === 'credits';
      const currentToken = () => onCredits ? window.crCreditIdentity.current() : getToken();
      const token = currentToken();
      if (onCredits && !token) {
        return window.crCreditIdentity.ensure().then(() => refreshStatus()).catch(() => {
          creditNumber.textContent = '—';
          currentMessage('Session indisponible. Réessaie dans un instant.');
        });
      }
      if (!token) {
        status.textContent = errors.account_required;
        currentMessage(errors.account_required);
        login.hidden = false;
        return;
      }
      const run = panelRun;
      const payment = returned === 'retour';
      const isCurrent = () => run === panelRun && token === currentToken();
      if (payment) {
        waiting.hidden = false;
        billing.hidden = true;
        status.textContent = 'Confirmation Stripe en cours';
        message.textContent = '';
      }
      const confirmed = data => data?.billing?.subscription?.paidUntil > Date.now();
      let latest;
      const task = (async () => {
        const delays = payment ? [0, 1500, 3000, 5000, 8000, 8000, 12000] : [0];
        for (const delay of delays) {
          if (delay) await new Promise(resolve => setTimeout(resolve, delay));
          if (!isCurrent()) return;
          try {
            latest = await requestPlus('status', token, returned === 'retour' || returned === 'gestion' ? {refresh: true} : {}, 18000);
            if (!isCurrent()) return;
            showState(latest);
            if (confirmed(latest)) break;
          } catch (error) {
            if (!isCurrent()) return;
            if (error.status === 401) {
              login.hidden = false;
              status.textContent = errors.account_required;
              break;
            }
          }
        }
        if (!isCurrent()) return;
        waiting.hidden = true;
        if (latest && (!payment || confirmed(latest))) showState(latest);
        if (latest && payment && !confirmed(latest) && !latest.plus.active) status.textContent = 'Confirmation Stripe en attente';
        if (!latest && login.hidden) status.textContent = 'Statut indisponible.';
        if (returned === 'annule') message.textContent = testBilling ? 'Paiement de test annulé.' : 'Paiement annulé.';
        if (payment) message.textContent = confirmed(latest) ? (testBilling ? 'Abonnement de test confirmé.' : 'Abonnement confirmé.')
          : 'Stripe n’a pas encore confirmé le paiement. Le statut sera actualisé à ton retour sur cette page.';
      })();
      statusRefresh = task;
      void task.finally(() => { if (statusRefresh === task) statusRefresh = null; });
      return task;
    }
    function openPanel(page) {
      panelRun++;
      if (page === 'alertes-plus' && !alertEditing && !alertFuelChosen) setAlertDefaultFuel();
      statusRefresh = null;
      form.hidden = true;
      code.value = '';
      toggle.setAttribute('aria-expanded', 'false');
      clearPreview();
      [login, alertsLogin].forEach(button => { button.hidden = !!getToken(); });
      if (!getToken()) {
        claim.hidden = true;
        countdown.hidden = true;
        rewards.hidden = true;
      }
      alertSection.hidden = true;
      billing.hidden = true;
      portal.hidden = true;
      subscription.hidden = true;
      waiting.hidden = true;
      status.textContent = 'Chargement de ton compte…';
      currentMessage('');
      copyGift.hidden = page !== 'plus' || !linkedGift;
      if (!copyGift.hidden) {
        code.value = linkedGift;
        form.hidden = false;
        toggle.setAttribute('aria-expanded', 'true');
        if (!getToken()) message.textContent = 'Connecte-toi pour activer ton code cadeau.';
      }
      if (accountState && (getToken() || page === 'credits')) showState(accountState);
      const returned = page === 'plus' ? billingReturn : null;
      if (page === 'plus' && getToken()) billingReturn = null;
      void refreshStatus(returned || (page === 'plus' ? 'gestion' : undefined));
    }
    function closePanel() {
      panelRun++;
      statusRefresh = null;
      resetReward();
      if (creditDialog.open) creditDialog.close('later');
    }
    window.crRegisterPlus(openMoney);
    window.addEventListener('cr-page-shown', event => {
      closePanel();
      if (moneyPages.includes(event.detail)) openPanel(event.detail);
    });
    window.addEventListener('cr-account-updated', () => {
      if (moneyPages.includes(pageActuelle()) && accountState === undefined) openPanel(pageActuelle());
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden || busy) return;
      if (moneyPages.includes(pageActuelle())) void refreshStatus(pageActuelle() === 'plus' ? 'gestion' : undefined);
      else refreshHeader(true);
    });
    const alertForm = alertSection.querySelector('[data-plus-alert-form]');
    const alertList = alertSection.querySelector('[data-plus-alert-list]');
    const alertSaved = alertList.parentElement;
    const alertTitle = alertForm.querySelector('h2');
    const addAlert = alertForm.querySelector('[data-plus-add-alert]');
    const addAlertLabel = addAlert.querySelector('span');
    const alertCost = addAlert.querySelector('[data-alert-cost]');
    const cancelAlert = alertForm.querySelector('[data-plus-cancel-edit]');
    const alertAddress = alertForm.querySelector('#crAlertAddress');
    const alertAddressMessage = alertForm.querySelector('[data-alert-address-message]');
    const alertAddressResults = alertForm.querySelector('#crAlertSuggestions');
    const alertRange = alertForm.elements.seuil;
    const alertPlace = alertForm.elements.place;
    const alertFuel = alertForm.elements.carburant;
    const alertRadius = alertForm.elements.rayon;
    const alertSelects = [alertPlace, alertFuel, alertRadius];
    window.crUi.enhanceSelects(alertForm);
    ['pin', 'fuel', 'compass'].forEach((name, index) => {
      const button = alertSelects[index].nextElementSibling.querySelector('.cr-ui-select-button');
      button.insertAdjacentHTML('afterbegin', '<span class="cr-alert-select-icon" aria-hidden="true">' + icon(name, 15) + '</span>');
    });
    let alertEditing;
    let alertFuelChosen = false;
    let alertPosition;
    let alertSelection;
    let alertRetry;
    let alertPending = false;
    let alertListKey;
    let alertLookup = 0;
    let alertLookupTimer;
    let alertOptions = [];
    let highlightedAlertOption = -1;

    function updateAlertRange() {
      if (alertRange.max === '8' && alertRange.value !== '8') {
        alertRange.max = '6';
        alertForm.querySelector('.cr-alert-range-labels span:last-child').textContent = '6 %';
      }
      alertForm.querySelector('[data-alert-threshold]').textContent = alertRange.value + ' %';
      alertForm.querySelector('#crAlertThresholdDetail').textContent =
        'Alerte lorsque le prix est inférieur de ' + alertRange.value + ' % à la moyenne de la zone.';
      alertRange.style.setProperty('--cr-alert-range-progress',
        ((alertRange.value - 1) / (Number(alertRange.max) - 1) * 100) + '%');
    }

    function closeAlertSuggestions() {
      clearTimeout(alertLookupTimer);
      alertLookup++;
      alertOptions = [];
      highlightedAlertOption = -1;
      alertAddressResults.replaceChildren();
      alertAddressResults.hidden = true;
      alertAddress.setAttribute('aria-expanded', 'false');
      alertAddress.removeAttribute('aria-activedescendant');
    }

    function setAlertAddressMode() {
      const manual = alertPlace.value === 'address';
      alertAddress.closest('.cr-alert-address').hidden = !manual;
      closeAlertSuggestions();
      alertAddressMessage.textContent = '';
      return manual;
    }

    function setAlertDefaultFuel() {
      const preferred = localStorage.getItem('cr_preferred_fuel');
      const active = window.crActiveVehicle?.();
      const vehicleFuel = active?.type && window.crFuelForActive?.();
      alertFuel.value = Object.hasOwn(FL, preferred) ? preferred
        : Object.hasOwn(FL, vehicleFuel) ? vehicleFuel : 'Gazole';
      window.crUi.refreshSelect(alertFuel);
    }

    function showAlertForm(item) {
      alertEditing = item;
      alertPosition = undefined;
      alertSelection = undefined;
      alertFuelChosen = false;
      alertForm.reset();
      if (item) {
        alertFuel.value = item.carburant;
        const place = {name: item.name, lat: item.lat, lon: item.lon};
        if (['Ma position', 'Position actuelle'].includes(item.name)) alertPosition = place;
        else {
          alertPlace.value = 'address';
          alertSelection = place;
          alertAddress.value = item.name;
        }
        alertRadius.value = String(item.rayon);
      } else setAlertDefaultFuel();
      alertSelects.forEach(window.crUi.refreshSelect);
      alertRange.max = item?.seuil === 8 ? '8' : '6';
      alertRange.value = item?.seuil ?? 3;
      alertForm.querySelector('.cr-alert-range-labels span:last-child').textContent = alertRange.max + ' %';
      setAlertAddressMode();
      updateAlertRange();
      alertTitle.textContent = item ? 'Modifier l’alerte' : 'Nouvelle alerte';
      addAlertLabel.textContent = item ? 'Enregistrer les modifications' : 'Activer l’alerte';
      cancelAlert.hidden = !item;
      alertCost.hidden = window.CR_FREE_ACCESS || !!item || accountState?.plus.active === true;
    }

    const normalizeAlertAddress = value => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('fr');

    function chooseAlertAddress(index) {
      alertSelection = alertOptions[index];
      if (!alertSelection) return;
      alertAddress.value = alertSelection.name;
      closeAlertSuggestions();
      alertAddressMessage.textContent = '';
    }

    function drawAlertSuggestions(options) {
      alertOptions = options.slice(0, 5);
      alertAddressResults.replaceChildren(...alertOptions.map((place, index) => {
        const option = document.createElement('li');
        option.id = 'crAlertSuggestion-' + index;
        option.setAttribute('role', 'option');
        option.setAttribute('aria-selected', 'false');
        option.innerHTML = icon('pin', 16);
        option.append(place.name);
        option.addEventListener('mousedown', event => event.preventDefault());
        option.addEventListener('click', () => { chooseAlertAddress(index); alertAddress.focus(); });
        return option;
      }));
      alertAddressResults.hidden = !alertOptions.length;
      alertAddress.setAttribute('aria-expanded', String(!!alertOptions.length));
    }

    alertRange.addEventListener('input', updateAlertRange);
    alertFuel.addEventListener('change', () => { alertFuelChosen = true; });
    alertPlace.addEventListener('change', () => {
      alertPosition = undefined;
      if (setAlertAddressMode() && !alertSelection) alertAddress.focus();
    });
    alertAddress.addEventListener('input', () => {
      alertSelection = undefined;
      closeAlertSuggestions();
      const query = alertAddress.value.trim();
      alertAddressMessage.textContent = '';
      if (query.length < 3) return;
      const lookup = alertLookup;
      const local = getReps().filter(place => normalizeAlertAddress(place.name).includes(normalizeAlertAddress(query)));
      alertLookupTimer = setTimeout(async () => {
        if (lookup !== alertLookup) return;
        alertAddressMessage.textContent = 'Recherche d’adresses…';
        try {
          const matches = await crTripGeocode(query, 5);
          if (lookup !== alertLookup) return;
          drawAlertSuggestions([...local, ...matches.map(place => ({...place, name: place.label}))]);
          alertAddressMessage.textContent = alertOptions.length ? '' : 'Aucune adresse trouvée. Essaie avec la commune ou le code postal.';
        } catch {
          if (lookup !== alertLookup) return;
          drawAlertSuggestions(local);
          alertAddressMessage.textContent = alertOptions.length ? '' : 'La recherche d’adresses est indisponible. Réessaie dans un instant.';
        }
      }, 250);
    });
    alertAddress.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        closeAlertSuggestions();
        alertAddressMessage.textContent = '';
      } else if (event.key === 'Enter' && alertOptions.length) {
        event.preventDefault();
        chooseAlertAddress(Math.max(highlightedAlertOption, 0));
      } else if (['ArrowDown', 'ArrowUp'].includes(event.key) && alertOptions.length) {
        event.preventDefault();
        const direction = event.key === 'ArrowDown' ? 1 : -1;
        highlightedAlertOption = highlightedAlertOption < 0 && direction < 0 ? alertOptions.length - 1
          : (highlightedAlertOption + alertOptions.length + direction) % alertOptions.length;
        const selected = alertAddressResults.children[highlightedAlertOption];
        alertAddress.setAttribute('aria-activedescendant', selected.id);
        Array.from(alertAddressResults.children).forEach(option => option.setAttribute('aria-selected', String(option === selected)));
        selected.scrollIntoView({block: 'nearest'});
      }
    });
    alertAddress.closest('.cr-alert-address').addEventListener('focusout', event => {
      if (!alertAddress.closest('.cr-alert-address').contains(event.relatedTarget)) closeAlertSuggestions();
    });
    alertsPage.addEventListener('pointerdown', event => {
      if (!alertAddress.closest('.cr-alert-address').contains(event.target) && !alertAddressResults.hidden) closeAlertSuggestions();
    });
    cancelAlert.addEventListener('click', () => {
      const card = alertList.querySelector('[data-alert-id="' + alertEditing?.id + '"]');
      showAlertForm();
      card?.querySelector('button')?.focus();
    });

    function alertFeedback(type, title, message) {
      if (window.crUi) window.crUi.notify({type, title, message});
      else currentMessage(title + ' ' + message);
    }

    async function alertNotifications() {
      if (!('Notification' in window) || !navigator.serviceWorker || !('PushManager' in window)) {
        throw new Error('Cet appareil ne prend pas en charge les notifications.');
      }
      const permission = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
      if (permission !== 'granted') throw new Error('Autorise les notifications pour activer cette alerte.');
      const registration = await crAlertTimeout(navigator.serviceWorker.ready, 10000, 'Le service de notifications ne répond pas.');
      try {
        const subscription = await registration.pushManager.getSubscription() || await registration.pushManager.subscribe({
          userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
        });
        return subscription.toJSON();
      } catch {
        throw new Error('Impossible de configurer les notifications sur cet appareil.');
      }
    }

    function renderAlerts(state) {
      alertCost.hidden = window.CR_FREE_ACCESS || !!alertEditing || state.plus.active;
      const localAlerts = state.alerts.filter(item => (item.country || 'france') === 'france');
      const key = JSON.stringify([getToken(), localAlerts]);
      if (key === alertListKey) return;
      alertListKey = key;
      alertSaved.hidden = !localAlerts.length;
      alertList.replaceChildren();
      for (const item of localAlerts) {
        const card = document.createElement('li');
        card.className = 'cr-money-panel cr-alert-card';
        card.dataset.alertId = item.id;
        const name = document.createElement('h3');
        name.textContent = item.name;
        const badge = document.createElement('span');
        badge.className = 'cr-alert-badge' + (item.active ? ' is-active' : '');
        const caption = item.active ? 'Active' : item.paused ? 'En pause' : item.needsNotifications ? 'À réactiver' : 'Inactive';
        badge.innerHTML = item.active ? icon('tick', 14) : '';
        badge.append(caption);
        const heading = document.createElement('div');
        heading.className = 'cr-alert-card-head';
        heading.append(name, badge);
        const metrics = document.createElement('p');
        metrics.textContent = (FL[item.carburant] || item.carburant) + ' · ' + item.rayon + ' km · seuil ' + item.seuil + ' %';
        const controls = document.createElement('div');
        controls.className = 'cr-alert-card-actions';
        for (const [action, label, glyph] of [
          ['edit', 'Modifier', 'edit'], ['toggle', item.active ? 'Désactiver' : 'Réactiver', item.active ? 'pause' : 'bell'],
          ['remove', 'Supprimer', 'trash'],
        ]) {
          const button = document.createElement('button');
          button.type = 'button';
          button.dataset.alertAction = action;
          button.innerHTML = icon(glyph, 16);
          button.append(label);
          button.addEventListener('click', () => controlAlert(item, action, button));
          controls.append(button);
        }
        card.append(heading, metrics, window.crMenuActionDisclosure?.(heading.textContent.trim(), controls) || controls);
        alertList.append(card);
      }
    }

    async function controlAlert(item, action, button) {
      if (alertPending || busy || !accountState) return;
      if (action === 'edit') {
        showAlertForm(item);
        alertTitle.focus();
        return;
      }
      const token = getToken();
      const current = () => token === getToken() && pageActuelle() === 'alertes-plus';
      alertPending = true;
      button.disabled = true;
      try {
        if (action === 'remove' && !await window.crUi.confirm({title: 'Supprimer cette alerte ?',
          message: 'L’alerte « ' + item.name + ' » sera retirée de ta liste.', confirmLabel: 'Supprimer', kind: 'danger'})) return;
        if (!current()) return;
        const sub = action === 'toggle' && !item.active && item.needsNotifications ? await alertNotifications() : undefined;
        if (!current()) return;
        const state = await act('alerts/' + action, {id: item.id, active: !item.active, sub});
        if (!state) return;
        if (action === 'remove' && alertEditing?.id === item.id) showAlertForm();
        showState(state);
        const label = action === 'remove' ? 'Alerte supprimée' : item.active ? 'Alerte mise en pause' : 'Alerte réactivée';
        alertFeedback('success', label, item.name);
        const card = alertList.querySelector('[data-alert-id="' + item.id + '"]');
        if (card) card.querySelector('[data-alert-action="' + action + '"]').focus({preventScroll: true});
        else addAlert.focus({preventScroll: true});
      } catch (error) {
        if (current()) alertFeedback('error', 'Alerte indisponible', error.message);
      } finally {
        alertPending = false;
        button.disabled = false;
      }
    }

    alertForm.addEventListener('submit', async event => {
      event.preventDefault();
      const before = accountState;
      if (busy || alertPending || !before) return;
      const token = getToken();
      const current = () => token === getToken() && pageActuelle() === 'alertes-plus';
      const values = new FormData(alertForm);
      const editing = alertEditing;
      const manual = values.get('place') === 'address';
      let place = manual ? alertSelection : alertPosition;
      if (manual && !place) {
        alertAddressMessage.textContent = 'Choisis une adresse dans les suggestions.';
        alertAddress.focus();
        return;
      }
      alertPending = true;
      addAlert.disabled = true;
      cancelAlert.disabled = true;
      currentMessage('');
      const caption = addAlertLabel.textContent;
      try {
        if (!editing && !await askCredit(before, 1, 'Activer une alerte',
          'Reçois une notification quand le prix baisse dans la zone choisie.', 'bell')) return;
        if (!current()) return;
        addAlertLabel.textContent = editing ? 'Enregistrement…' : 'Activation en cours…';
        const sub = editing || before.alertsPreview ? undefined : await alertNotifications();
        if (!current()) return;
        if (!place && !manual) {
          try { place = {...await crTripGeolocation(), name: 'Ma position'}; }
          catch { throw new Error('Ta position est indisponible. Autorise la localisation ou choisis une adresse.'); }
        }
        if (!current()) return;
        const settings = {name: place.name.slice(0, 80), lat: place.lat, lon: place.lon, sub,
          carburant: values.get('carburant'), rayon: Number(values.get('rayon')), seuil: Number(values.get('seuil'))};
        const fingerprint = JSON.stringify(settings);
        if (!editing && (alertRetry?.fingerprint !== fingerprint || alertRetry?.token !== token)) {
          alertRetry = {fingerprint, token, id: crypto.randomUUID()};
        }
        const state = await act(editing ? 'alerts/edit' : 'alerts/add',
          {id: editing?.id || alertRetry.id, settings, confirm: !before.plus.active});
        if (!state) return;
        alertRetry = undefined;
        showAlertForm();
        showState(state);
        alertFeedback('success', editing ? 'Alerte modifiée' : 'Alerte activée', place.name);
      } catch (error) {
        if (current()) alertFeedback('error', 'Alerte indisponible', error.message || 'Réessaie dans un instant.');
      } finally {
        alertPending = false;
        addAlert.disabled = false;
        cancelAlert.disabled = false;
        addAlertLabel.textContent = alertEditing ? caption : 'Activer l’alerte';
      }
    });
    showAlertForm();

    const tripPrice = new Intl.NumberFormat('fr-FR', {style: 'currency', currency: 'EUR', minimumFractionDigits: 3, maximumFractionDigits: 3});
    const tripTotal = new Intl.NumberFormat('fr-FR', {style: 'currency', currency: 'EUR'});
    const tripDistance = new Intl.NumberFormat('fr-FR', {maximumFractionDigits: 1});
    const tripReasons = ['Meilleur coût total', 'Meilleur prix au litre', 'Détour le plus court'];

    function tripIcon(name) {
      const icon = document.createElement('span');
      icon.setAttribute('aria-hidden', 'true');
      icon.innerHTML = ic(name, '16px');
      return icon;
    }

    function showTripResult(section, result, trip) {
      section.dispatchEvent(new Event('cr-trip-reset'));
      const byStation = new Map();
      result.choices.forEach(({station}, index) => {
        const id = station.id ?? station.address;
        if (!byStation.has(id)) byStation.set(id, {station, reasons: []});
        if (tripReasons[index]) byStation.get(id).reasons.push(tripReasons[index]);
      });
      // Les anciennes réponses en cache ne contiennent que les choix principaux.
      for (const station of result.otherStations || []) {
        if (!byStation.has(station.id)) byStation.set(station.id, {station, reasons: []});
      }
      const ranked = [...byStation.values()].sort((a, b) => window.crCompareTrip(a.station, b.station));
      const entries = ranked.filter((entry, index) => index < 2 || entry.reasons.length);
      const best = entries[0].station;
      entries[0].reasons.unshift('Meilleur compromis prix et temps');

      const header = document.createElement('div');
      header.className = 'cr-trip-compare-head';
      const title = document.createElement('h3');
      title.textContent = 'Comparaison de ' + result.verified + ' stations vérifiées';
      header.append(title);

      const mapButton = document.createElement('button');
      mapButton.type = 'button';
      mapButton.className = 'cr-trip-map-button';
      const mapCaption = document.createTextNode(' Voir la carte');
      mapButton.append(tripIcon('map'), mapCaption);
      mapButton.setAttribute('aria-expanded', 'false');
      mapButton.setAttribute('aria-controls', 'crTripCompareMap');
      const mapped = entries.filter(({station}) => Number.isFinite(station.lat) && Number.isFinite(station.lon));
      if (mapped.length) header.append(mapButton);

      const cards = document.createElement('div');
      cards.className = 'cr-trip-compare-grid';
      const note = document.createElement('p');
      note.className = 'cr-trip-compare-note';
      note.textContent = (result.direct
        ? 'Trajet direct : ' + tripDistance.format(result.direct.km) + ' km · ' + Math.round(result.direct.minutes) + ' min. '
        : '') + 'Pour le classement, 4 min de détour doivent faire économiser plus de 1 €. Le coût affiché inclut uniquement le carburant acheté et celui du détour.';

      const mapPanel = document.createElement('section');
      mapPanel.id = 'crTripCompareMap';
      mapPanel.hidden = true;
      mapPanel.setAttribute('aria-label', 'Carte des stations comparées');
      const mapSurface = document.createElement('div');
      mapSurface.className = 'cr-trip-compare-map';
      const mapStatus = document.createElement('p');
      mapStatus.setAttribute('role', 'status');
      mapPanel.append(mapStatus, mapSurface);
      section.replaceChildren(header, cards, note, mapPanel);
      if (trip) {
        const favorite = document.createElement('button');
        favorite.type = 'button';
        favorite.className = 'add-btn';
        favorite.textContent = 'Ajouter cette destination aux favoris';
        favorite.addEventListener('click', () => enregistrerDestinationFavorite(trip.destination, trip.destinationName));
        section.append(favorite);
      }
      section.classList.add('cr-trip-compared');

      let stationMap, routeLayer, revision = 0;
      const routes = new Map();
      const bounds = {padding:[36,36],maxZoom:15,animate:false};
      const endpoints = trip ? [[trip.origin.lat,trip.origin.lon],[trip.destination.lat,trip.destination.lon]] : [];
      async function trace(leaflet, stop) {
        if (!trip || !stop) return;
        const id = ++revision;
        routeLayer?.remove();
        routeLayer = null;
        const via = getNames()[stop.id] || stop.address || stop.city || 'la station';
        mapStatus.textContent = 'Calcul du trajet via ' + via + '…';
        try {
          if (!routes.has(stop)) routes.set(stop, crTripRoad(trip.origin,trip.destination,stop,true));
          const road = await routes.get(stop);
          if (id !== revision || !mapPanel.isConnected) return;
          const line = road.geometry?.coordinates;
          if (!Array.isArray(line) || line.length < 2 || !line.every(p=>Array.isArray(p)&&crTripCoordValid(p[1],p[0]))) throw Error('geometry');
          const path = line.map(([lon,lat])=>[lat,lon]);
          routeLayer = leaflet.layerGroup([
            leaflet.polyline(path,{color:'#fff',weight:8,interactive:false}),
            leaflet.polyline(path,{color:'#225bdc',weight:5,interactive:false})
          ]).addTo(stationMap);
          stationMap.fitBounds([...endpoints,[stop.lat,stop.lon],...path],bounds);
          mapStatus.textContent = 'A · Départ → ' + via + ' → B · Arrivée';
        } catch {
          routes.delete(stop);
          if (id === revision) mapStatus.textContent = 'Tracé indisponible. A · Départ, B · Arrivée.';
        }
      }
      const markers = new Map();
      function closeMap() {
        mapPanel.hidden = true;
        mapButton.setAttribute('aria-expanded', 'false');
        mapCaption.textContent = ' Voir la carte';
        revision++;
        routeLayer = null;
        if (stationMap) stationMap.remove();
        stationMap = null;
        markers.clear();
      }
      section.addEventListener('cr-trip-reset', closeMap, {once: true});

      async function openMap(station) {
        mapPanel.hidden = false;
        mapButton.setAttribute('aria-expanded', 'true');
        mapCaption.textContent = ' Masquer la carte';
        mapStatus.textContent = stationMap ? '' : 'Chargement de la carte…';
        mapPanel.scrollIntoView({block: 'nearest'});
        try {
          const leaflet = await crLoadLeaflet();
          if (!mapPanel.isConnected || mapPanel.hidden) return;
          if (!stationMap) {
            stationMap = leaflet.map(mapSurface, {scrollWheelZoom: false});
            crMapTiles(stationMap);
            const points = [...endpoints];
            endpoints.forEach((position,i)=>{
              const title = i ? 'B · Arrivée' : 'A · Départ';
              const icon = leaflet.divIcon({className:'cr-trip-endpoint',html:i?'B':'A',
                iconSize:[26,26],iconAnchor:[13,13],popupAnchor:[0,-14]});
              leaflet.marker(position,{icon,title,alt:title,zIndexOffset:900}).bindPopup(title).addTo(stationMap);
            });
            for (const {station: point} of mapped) {
              const icon = crStationMapIcon({best: point === best});
              const position = [point.lat, point.lon];
              const popup = document.createElement('div');
              const name = document.createElement('strong');
              name.textContent = getNames()[point.id] || point.address || point.city || 'Station-service';
              const price = document.createElement('div');
              price.textContent = tripPrice.format(point.price) + '/L';
              popup.append(name, price);
              const marker = leaflet.marker(position, {icon, title: name.textContent, alt: name.textContent,
                zIndexOffset: point === best ? 500 : 0})
                .bindPopup(popup).addTo(stationMap);
              marker.on('click',()=>trace(leaflet,point));
              markers.set(point, marker);
              points.push(position);
            }
            stationMap.fitBounds(points,bounds);
          }
          mapStatus.textContent = '';
          const stop = station || (markers.has(best) ? best : mapped[0]?.station);
          if (station) markers.get(station)?.openPopup();
          await trace(leaflet,stop);
        } catch {
          mapStatus.textContent = 'La carte est indisponible. Réessaie dans un instant.';
        }
      }
      mapButton.addEventListener('click', () => mapPanel.hidden ? openMap() : closeMap());

      for (const {station, reasons} of entries) {
        const recommended = station === best;
        const card = document.createElement('article');
        card.className = 'cr-trip-compare-card' + (recommended ? ' recommended' : '');
        const heading = document.createElement('div');
        heading.className = 'cr-trip-station-head';
        const icon = tripIcon(recommended ? 'star' : 'fuel');
        const name = document.createElement('h4');
        name.textContent = getNames()[station.id] || station.address || station.city || 'Station-service';
        const stationText = document.createElement('div');
        stationText.append(name);
        if (station.city && station.city !== name.textContent) {
          const city = document.createElement('p');
          city.textContent = station.city;
          stationText.append(city);
        }
        heading.append(icon, stationText);
        const reason = document.createElement('p');
        reason.className = 'cr-trip-station-reason';
        reason.textContent = reasons.join(' · ');
        card.append(heading);
        if (reasons.length) card.append(reason);

        const metrics = document.createElement('dl');
        metrics.className = 'cr-trip-station-metrics';
        const distance = Number.isFinite(station.km) ? '+' + tripDistance.format(station.km) + ' km' : '—';
        for (const [label, metric, iconName] of [
          ['Prix au litre', tripPrice.format(station.price), 'fuel'],
          ['Distance en plus', distance, 'compass'],
          ['Temps en plus', '+' + Math.round(station.minutes) + ' min', 'clock'],
        ]) {
          const measure = document.createElement('div');
          const key = document.createElement('dt');
          key.append(tripIcon(iconName), label);
          const value = document.createElement('dd');
          value.textContent = metric;
          measure.append(key, value);
          metrics.append(measure);
        }
        const footer = document.createElement('div');
        footer.className = 'cr-trip-station-footer';
        const cost = document.createElement('div');
        const costLabel = document.createElement('span');
        costLabel.textContent = 'Coût total estimé';
        const amount = document.createElement('strong');
        amount.textContent = tripTotal.format(station.total);
        cost.append(costLabel, amount);
        const difference = document.createElement('p');
        difference.className = 'cr-trip-station-difference';
        if (!recommended) {
          const delta = Math.round((station.total - best.total) * 100) / 100;
          const time = Math.round(station.minutes - best.minutes);
          difference.textContent = (delta === 0 ? 'Même coût' :
            tripTotal.format(Math.abs(delta)) + (delta < 0 ? ' de moins' : ' de plus')) +
            (time ? ' · ' + (time > 0 ? '+' : '−') + Math.abs(time) + ' min' : '') +
            ' par rapport à la recommandation';
          cost.append(difference);
        }
        footer.append(cost);
        if (mapped.some(point => point.station === station)) {
          const pin = document.createElement('button');
          pin.type = 'button';
          pin.className = 'cr-trip-map-button';
          pin.setAttribute('aria-label', 'Sur la carte : ' + name.textContent);
          pin.append(tripIcon('pin'), ' Sur la carte');
          pin.addEventListener('click', () => openMap(station));
          footer.append(pin);
        }
        card.append(metrics, footer);
        if (trip && mapped.some(point => point.station === station)) {
          const {origin, destination} = trip;
          const link = document.createElement('a');
          link.className = 'go cr-trip-navigation';
          link.href = getNavigationUrlWithWaypoints(origin.lat, origin.lon, station.lat, station.lon,
            destination.lat + ',' + destination.lon);
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          link.textContent = 'Itinéraire avec arrêt (Google Maps)';
          card.append(link);
        }
        cards.append(card);
      }
      section.hidden = false;
    }

    window.crRunCreditTrip = async function (trip, run) {
      let token;
      try { token = await window.crCreditIdentity.ensure(); }
      catch { if (run === crTripRun) crTripStatus('Session indisponible. Réessaie dans un instant.'); return; }
      const current = () => run === crTripRun && token === window.crCreditIdentity.current();
      if (!current() || pageActuelle() !== 'trajet') return;
      const vehicle = radarVehicleConfig();
      if (!vehicle) {
        crTripStatus('Configure ton véhicule pour calculer le coût du trajet.');
        return;
      }
      const {origin, destination, fuel} = trip;
      const params = {origin: {lat: origin.lat, lon: origin.lon},
        destination: {lat: destination.lat, lon: destination.lon}, fuel, ...vehicle};
      try {
        crTripStatus('Vérification du trajet…');
        let state = await requestPlus('trip/available', token, {params});
        if (!current()) return;
        if (!state.result) {
          if (pageActuelle() !== 'trajet') {
            crTripStatus('');
            return;
          }
          const allowed = await askCredit(state, 1, 'Calculer mon trajet',
            'Compare les stations, les détours et le coût total sur ton itinéraire.', 'route');
          if (!current() || pageActuelle() !== 'trajet') return;
          if (!allowed) {
            crTripStatus('');
            return;
          }
          crTripStatus('Calcul du trajet et comparaison des stations…');
          state = await requestPlus('trip', token, {id: crypto.randomUUID(), confirm: !state.plus.active, params}, 42000);
          if (!current()) return;
        }
        showState(state);
        window.crTripVerifiedMeta = trip;
        crTripStatus('');
        const result = document.getElementById('trajetResult');
        document.getElementById('crTripAlternatives')?.dispatchEvent(new Event('cr-trip-reset'));
        result.removeAttribute('role');
        result.removeAttribute('aria-live');
        const section = document.createElement('section');
        section.id = 'crTripAlternatives';
        result.replaceChildren(section);
        showTripResult(section, state.result, trip);
      } catch (error) {
        if (current()) crTripStatus(errors[error.message] || 'Le trajet est indisponible.');
      }
    };

    const renderAlternatives = window.crTripRenderAlternatives;
    window.crTripRenderAlternatives = function (candidates) {
      document.getElementById('crTripAlternatives')?.dispatchEvent(new Event('cr-trip-reset'));
      renderAlternatives(candidates);
      const alternatives = document.getElementById('crTripAlternatives');
      const token = getToken();
      const trip = window.crTripVerifiedMeta;
      document.querySelector('[data-plus-trip-button]')?.remove();
      if (!alternatives || candidates.length < 2 || !token || !trip) return;
      if (tripComparison?.run !== crTripRun || tripComparison?.token !== token) {
        tripComparison = {run: crTripRun, token, id: crypto.randomUUID()};
      }
      const comparison = tripComparison;
      if (comparison.result) return showTripResult(alternatives, comparison.result, trip);
      alternatives.hidden = true;
      const vehicle = radarVehicleConfig();
      const {origin, destination, fuel} = trip;
      comparison.params ||= vehicle && {origin: {lat: origin.lat, lon: origin.lon},
        destination: {lat: destination.lat, lon: destination.lon}, fuel, ...vehicle};
      (comparison.params ? requestPlus('trip/available', token, {params: comparison.params}) : requestPlus('status', token)).then(state => {
        if (!alternatives.isConnected || comparison.run !== crTripRun || token !== getToken()) return;
        if (comparison.result) return showTripResult(alternatives, comparison.result, trip);
        if (state.result) {
          comparison.result = state.result;
          return showTripResult(alternatives, state.result, trip);
        }
        if (!state.trip) {
          alternatives.hidden = false;
          return;
        }
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'add-btn';
        button.dataset.plusTripButton = '';
        const stateIsPlus = state.plus.active;
        const caption = window.CR_FREE_ACCESS ? 'Comparer les autres stations' : stateIsPlus ? 'Comparer les autres stations · inclus dans Plus' : 'Comparer les autres stations · 1 crédit';
        button.textContent = caption;
        alternatives.before(button);
        button.addEventListener('click', async () => {
          button.disabled = true;
          try {
            const before = accountState || state;
            const allowed = await askCredit(before, 1, 'Comparer les stations',
              'Trouve la station la plus économique, détour compris.', 'route');
            if (!allowed || token !== getToken() || comparison.run !== crTripRun || !button.isConnected) return;
            button.textContent = 'Comparaison en cours…';
            if (!comparison.params) throw new Error('vehicle');
            const result = await requestPlus('trip', token, {id: comparison.id, confirm: !before.plus.active,
              params: comparison.params}, 42000);
            if (token !== getToken() || comparison.run !== crTripRun) return;
            comparison.result = result.result;
            showState(result);
            const currentAlternatives = document.getElementById('crTripAlternatives');
            if (currentAlternatives) showTripResult(currentAlternatives, result.result, trip);
            document.querySelector('[data-plus-trip-button]')?.remove();
            button.remove();
          } catch (error) {
            if (!button.isConnected || comparison.run !== crTripRun) return;
            button.textContent = caption;
            const notice = document.createElement('p');
            notice.setAttribute('role', 'status');
            notice.dataset.plusTripButton = '';
            notice.textContent = error.message === 'vehicle' ? 'Configure ton véhicule pour comparer.'
              : errors[error.message] || 'La comparaison est indisponible.';
            button.before(notice);
            button.addEventListener('click', () => notice.remove(), {once: true});
          } finally {
            button.disabled = false;
          }
        });
      }).catch(() => { alternatives.hidden = false; });
    };
    function hasDetailedAnalysis() {
      return analysisState?.token === getToken() &&
        (analysisState.lifetime || analysisState.expires > Date.now() || analysisState.plusUntil > Date.now());
    }
    function showAnalysisError(message) {
      const target = document.getElementById('analyseLoading');
      if (target) target.textContent = message;
    }

    function showAnalysis(result, params) {
      if (params.stationId === null) afficherResultatZone(result.dates, result.average, params.period);
      else afficherResultatStation(result.dates, result.prices, result.average, params.period, {rang: null, total: 0});
    }

    function protectAnalysis(original, args, params, req) {
      const token = getToken();
      if (window.CR_FREE_ACCESS || params.period <= 7 || !token) return original(...args);
      const current = () => token === getToken() && req === analyseReqId;
      (async () => {
        try {
          const state = await requestPlus('status', token);
          if (!current()) return;
          if (pageActuelle() !== 'analyse') {
            showAnalysisError('Sélectionne une période pour afficher le graphique.');
            return;
          }
          if (!state.analysis) return original(...args);
          showState(state);
          const needsCredit = !hasDetailedAnalysis();
          if (!await askCredit(state, needsCredit ? 1 : 0, 'Analyse détaillée',
            'Accède aux historiques détaillés pendant 24 h.', 'chart') || !current()) {
            if (current()) showAnalysisError('Sélectionne une période pour afficher le graphique.');
            return;
          }
          const data = await requestPlus('analysis', token, {params, confirm: needsCredit}, 35000);
          if (current()) {
            showState(data);
            showAnalysis(data.result, params);
          }
        } catch (error) {
          if (!current()) return;
          if (analysisState?.token !== token) return original(...args);
          showAnalysisError(errors[error.message] || 'L’analyse détaillée est indisponible.');
        }
      })();
    }
    const analyzeZone = window.chargerSerieZone;
    window.chargerSerieZone = function (lat, lon, radius, period, fuel, req) {
      return protectAnalysis(analyzeZone, arguments, {center: {lat, lon}, radius, period, fuel, stationId: null}, req);
    };
    const analyzeStation = window.chargerSerieStation;
    window.chargerSerieStation = function (station, period, fuel, req) {
      return protectAnalysis(analyzeStation, arguments, {center: {lat: station.lat, lon: station.lon}, radius: 5,
        period, fuel, stationId: String(station.id)}, req);
    };
    window.crPlusAccess = {request: requestPlus, status: () => accountState, showState,
      openCredits: () => openMoney('credits'), askCredit};
    if (['retour', 'annule', 'gestion'].includes(billingReturn)) {
      back.searchParams.delete('plus');
      history.replaceState(history.state, '', back);
      openMoney('plus');
    } else if (linkedGift) {
      openMoney('plus');
      (giftLink[1] === 'copier-cadeau' ? copyGift : code).focus({preventScroll: true});
    } else refreshHeader(true);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
