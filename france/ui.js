(() => {
  'use strict';

  const language = document.documentElement.lang.slice(0, 2) || 'fr';
  const translations = {
    fr: { choose: 'Sélectionner', empty: 'Aucune option disponible', close: 'Fermer', cancel: 'Annuler', confirm: 'Confirmer', ok: 'Compris' },
    es: { choose: 'Seleccionar', empty: 'No hay opciones disponibles', close: 'Cerrar', cancel: 'Cancelar', confirm: 'Confirmar', ok: 'Entendido' },
    it: { choose: 'Seleziona', empty: 'Nessuna opzione disponibile', close: 'Chiudi', cancel: 'Annulla', confirm: 'Conferma', ok: 'Ho capito' },
  };
  const strings = translations[language] || translations.fr;
  const icons = {
    success: '<path d="m5 12 4 4L19 6"/>',
    error: '<circle cx="12" cy="12" r="9"/><path d="M12 8v4m0 4h.01"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    chevron: '<path d="m6 9 6 6 6-6"/>',
    danger: '<path d="M4 7h16M10 11v6m4-6v6M9 7V4h6v3m3 0-1 13H7L6 7"/>',
  };
  const icon = name => '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + icons[name] + '</svg>';

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  let nextId = 0;
  const controls = new WeakMap();
  let openControl;

  function optionDisabled(option) {
    return option.disabled || option.parentElement.disabled === true;
  }

  function labelControl(control, select) {
    const label = select.getAttribute('aria-labelledby') || select.labels?.[0]?.id;
    if (label) control.setAttribute('aria-labelledby', label);
    else control.setAttribute('aria-label', select.getAttribute('aria-label') || select.labels?.[0]?.textContent.trim() || strings.choose);
  }

  function selectOption(select, index) {
    const oldIndex = select.selectedIndex;
    select.selectedIndex = index;
    refreshSelect(select);
    if (index === oldIndex) return;
    select.dispatchEvent(new Event('input', { bubbles: true }));
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function mountChoices(select, wrapper, id) {
    wrapper.classList.add('cr-ui-choices');
    if (select.dataset.columns) wrapper.dataset.columns = select.dataset.columns;
    wrapper.setAttribute('role', 'radiogroup');
    labelControl(wrapper, select);
    const options = () => [...select.options];
    let radioButtons = [];
    let lastOptions = '';

    return () => {
      const source = options();
      const signature = JSON.stringify(source.map(option => [option.label, option.value, optionDisabled(option)]));
      if (signature !== lastOptions) {
        lastOptions = signature;
        wrapper.replaceChildren();
        radioButtons = source.map((option, index) => {
          const label = element('label', 'cr-ui-choice');
          const radio = element('input');
          radio.type = 'radio';
          radio.name = id;
          radio.addEventListener('change', () => selectOption(select, index));
          const caption = element('span', '', option.label);
          label.append(radio, caption);
          wrapper.append(label);
          return radio;
        });
      }
      radioButtons.forEach((radio, index) => {
        radio.checked = index === select.selectedIndex;
        radio.disabled = select.disabled || optionDisabled(source[index]);
      });
    };
  }

  function mountDropdown(select, wrapper, id) {
    const button = element('button', 'cr-ui-select-button');
    const value = element('span', 'cr-ui-select-value');
    const chevron = element('span', 'cr-ui-select-arrow');
    const list = element('div', 'cr-ui-select-list');
    const options = () => [...select.options];
    let activeIndex = -1;
    let typed = '';
    let lastKeyAt = 0;

    button.type = 'button';
    button.setAttribute('role', 'combobox');
    button.setAttribute('aria-haspopup', 'listbox');
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-controls', id);
    labelControl(button, select);
    labelControl(list, select);
    list.id = id;
    list.setAttribute('role', 'listbox');
    list.hidden = true;
    chevron.innerHTML = icon('chevron');
    button.append(value, chevron);
    wrapper.append(button);

    function close() {
      if (openControl !== control) return;
      button.setAttribute('aria-expanded', 'false');
      button.removeAttribute('aria-activedescendant');
      list.hidden = true;
      list.remove();
      openControl = null;
    }

    function highlight(index) {
      activeIndex = index;
      const option = list.children[index];
      [...list.children].forEach(node => node.classList.toggle('is-active', node === option));
      if (option) {
        button.setAttribute('aria-activedescendant', option.id);
        const optionBounds = option.getBoundingClientRect();
        const listBounds = list.getBoundingClientRect();
        if (optionBounds.top < listBounds.top) list.scrollTop += optionBounds.top - listBounds.top;
        else if (optionBounds.bottom > listBounds.bottom) list.scrollTop += optionBounds.bottom - listBounds.bottom;
      }
    }

    function renderOptions() {
      list.replaceChildren(...options().map((option, index) => {
        const row = element('div', 'cr-ui-select-option');
        row.id = id + '-' + index;
        row.dataset.index = index;
        row.setAttribute('role', 'option');
        row.setAttribute('aria-selected', String(option.selected));
        row.setAttribute('aria-disabled', String(optionDisabled(option)));
        const label = element('span', '', option.label);
        const check = element('span', 'cr-ui-select-check');
        check.innerHTML = icon('success');
        row.append(label, check);
        return row;
      }));
    }

    function open() {
      if (button.disabled) return;
      openControl?.close();
      typed = '';
      const available = options().findIndex(option => !optionDisabled(option));
      const selected = select.selectedOptions[0];
      const radarFilter = button.closest('.cr-radar-filter[open]');
      if (radarFilter) {
        list.classList.add('cr-radar-inline-options');
        renderOptions();
        wrapper.append(list);
        openControl = control;
        list.hidden = false;
        button.setAttribute('aria-expanded', 'true');
        highlight(selected && !optionDisabled(selected) ? select.selectedIndex : available);
        return;
      }
      const rect = button.getBoundingClientRect();
      const viewportWidth = document.documentElement.clientWidth;
      const width = Math.min(viewportWidth - 16, Math.max(rect.width, 184));
      const below = window.innerHeight - rect.bottom - 8;
      const up = below < 180 && rect.top > below;
      list.style.left = Math.max(8, Math.min(rect.left, viewportWidth - width - 8)) + 'px';
      list.style.width = width + 'px';
      list.style.maxHeight = Math.min(280, up ? rect.top - 8 : below) + 'px';
      list.style.top = up ? '' : Math.max(4, rect.bottom + 4) + 'px';
      list.style.bottom = up ? window.innerHeight - rect.top + 4 + 'px' : '';
      renderOptions();
      (button.closest('dialog[open]') || document.body).append(list);
      openControl = control;
      list.hidden = false;
      button.setAttribute('aria-expanded', 'true');
      highlight(selected && !optionDisabled(selected) ? select.selectedIndex : available);
    }

    function choose(index) {
      const option = select.options[index];
      if (!option || optionDisabled(option)) return;
      close();
      selectOption(select, index);
      const current = select.id ? document.getElementById(select.id) : select;
      const next = controls.get(current)?.button;
      if (next && next !== button) next.focus({ preventScroll: true });
    }

    function move(from, step) {
      const source = options();
      for (let index = from + step; index >= 0 && index < source.length; index += step) {
        if (!optionDisabled(source[index])) {
          highlight(index);
          return;
        }
      }
    }

    button.addEventListener('click', () => openControl === control ? close() : open());
    button.addEventListener('keydown', event => {
      const expanded = openControl === control;
      const key = event.key;
      if (key === 'Tab') {
        close();
        return;
      }
      if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key)) {
        event.preventDefault();
        if (!expanded) open();
        if (key === 'Home') move(-1, 1);
        else if (key === 'End') move(select.options.length, -1);
        else if (expanded) move(activeIndex, key === 'ArrowDown' ? 1 : -1);
      } else if (expanded && (key === 'Enter' || key === ' ')) {
        event.preventDefault();
        choose(activeIndex);
      } else if (expanded && key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close();
      } else if (key.length === 1 && key !== ' ' && !event.altKey && !event.ctrlKey && !event.metaKey) {
        event.preventDefault();
        if (!expanded) open();
        const now = Date.now();
        typed = (now - lastKeyAt < 650 ? typed : '') + key.toLocaleLowerCase(language);
        lastKeyAt = now;
        const match = options().findIndex(option => !optionDisabled(option) && option.label.toLocaleLowerCase(language).startsWith(typed));
        if (match >= 0) highlight(match);
      }
    });
    list.addEventListener('pointerdown', event => {
      if (event.pointerType === 'mouse' || list.classList.contains('cr-radar-inline-options')) event.preventDefault();
    });
    list.addEventListener('click', event => {
      const option = event.target.closest('[role="option"]');
      if (option) choose(Number(option.dataset.index));
    });

    const control = { button, list, close };
    return {
      ...control,
      render() {
        value.textContent = select.selectedOptions[0]?.label || strings.empty;
        button.disabled = select.disabled || !options().some(option => !optionDisabled(option));
        if (openControl === control) close();
      },
    };
  }

  function refreshSelect(select) {
    if (!select) return;
    const control = controls.get(select);
    if (!control) return;
    control.wrapper.hidden = select.hidden || select.style.display === 'none';
    control.render();
  }

  function enhanceSelects(container = document) {
    container.querySelectorAll('select[data-cr-select]').forEach(select => {
      if (controls.has(select)) return refreshSelect(select);
      const wrapper = element('div', 'cr-ui-select');
      const id = 'cr-ui-options-' + ++nextId;
      const control = select.dataset.crSelect === 'choices'
        ? { render: mountChoices(select, wrapper, id) }
        : mountDropdown(select, wrapper, id);
      controls.set(select, { ...control, wrapper });
      select.after(wrapper);
      select.classList.add('cr-ui-source');
      select.addEventListener('change', () => refreshSelect(select));
      new MutationObserver(() => refreshSelect(select)).observe(select, {
        attributes: true,
        attributeFilter: ['style', 'hidden', 'disabled', 'label', 'selected', 'value'],
        childList: true,
        characterData: true,
        subtree: true,
      });
      refreshSelect(select);
    });
  }

  function dismissSelectOutside(event) {
    if (!openControl || openControl.button.contains(event.target) || openControl.list.contains(event.target)) return;
    const radarFilter = openControl.button.closest('.cr-radar-filter');
    if (radarFilter?.contains(event.target) && event.type !== 'click') return;
    openControl.close();
  }
  document.addEventListener('pointerdown', dismissSelectOutside);
  document.addEventListener('focusin', dismissSelectOutside);
  document.addEventListener('click', dismissSelectOutside);
  document.addEventListener('close', event => {
    if (openControl && event.target.contains(openControl.button)) openControl.close();
  }, true);
  document.addEventListener('scroll', event => {
    if (!openControl || event.target === openControl.list) return;
    if (event.target === openControl.button.closest('.cr-radar-filter')) return;
    openControl.close();
  }, true);
  window.addEventListener('resize', () => openControl?.close());

  function dialog({ title, message, confirmLabel, cancelLabel = strings.cancel, kind = 'info', information = false }) {
    return new Promise(resolve => {
      const origin = document.activeElement;
      const panel = element('dialog', 'cr-credit-confirm cr-ui-dialog');
      const id = 'cr-ui-dialog-' + ++nextId;
      const form = element('form');
      form.method = 'dialog';
      const badge = element('div', 'cr-ui-dialog-symbol ' + (kind === 'danger' ? 'is-danger' : ''));
      badge.innerHTML = icon(kind === 'danger' ? 'danger' : 'info');
      const heading = element('h2', '', title);
      heading.id = id + '-title';
      const description = element('p', '', message);
      description.id = id + '-message';
      panel.setAttribute('aria-labelledby', heading.id);
      if (message) panel.setAttribute('aria-describedby', description.id);

      const actions = element('div', 'cr-ui-dialog-actions');
      const confirm = element('button', 'cr-ui-dialog-primary', confirmLabel || (information ? strings.ok : strings.confirm));
      confirm.value = 'confirm';
      actions.append(confirm);
      if (!information) {
        const cancel = element('button', 'cr-ui-dialog-secondary', cancelLabel);
        cancel.value = 'cancel';
        cancel.autofocus = true;
        actions.append(cancel);
      }
      form.append(badge, heading);
      if (message) form.append(description);
      form.append(actions);
      panel.append(form);
      document.body.append(panel);
      panel.addEventListener('close', () => {
        panel.remove();
        if (origin?.isConnected) origin.focus({ preventScroll: true });
        resolve(panel.returnValue === 'confirm');
      }, { once: true });
      panel.showModal();
    });
  }

  const notices = element('div', 'cr-ui-notices');
  const polite = element('div', 'cr-ui-visually-hidden');
  polite.setAttribute('role', 'status');
  const urgent = element('div', 'cr-ui-visually-hidden');
  urgent.setAttribute('role', 'alert');
  document.body.append(polite, urgent, notices);
  function notify({ type = 'info', title, message }) {
    const notice = element('div', 'cr-ui-notice');
    notice.dataset.type = type;
    const symbol = element('span', 'cr-ui-notice-symbol');
    symbol.innerHTML = icon(type);
    const content = element('div');
    const heading = element('strong', '', title);
    content.append(heading);
    if (message) content.append(element('p', '', message));
    const dismiss = element('button', 'cr-ui-notice-close');
    dismiss.type = 'button';
    dismiss.innerHTML = icon('close');
    dismiss.setAttribute('aria-label', strings.close + ' · ' + title);
    notice.append(symbol, content, dismiss);
    notices.append(notice);
    const live = type === 'error' ? urgent : polite;
    live.textContent = [title, message].filter(Boolean).join('. ');

    let timer;
    function remove() {
      clearTimeout(timer);
      notice.remove();
    }
    function schedule() {
      clearTimeout(timer);
      if (type !== 'error' && !notice.matches(':hover, :focus-within')) timer = setTimeout(remove, 6500);
    }
    dismiss.addEventListener('click', remove);
    notice.addEventListener('pointerenter', () => clearTimeout(timer));
    notice.addEventListener('pointerleave', schedule);
    notice.addEventListener('focusin', () => clearTimeout(timer));
    notice.addEventListener('focusout', () => requestAnimationFrame(schedule));
    schedule();
  }

  function setBusy(button, label) {
    const previousChildren = [...button.childNodes];
    const wasDisabled = button.disabled;
    const previousBusy = button.getAttribute('aria-busy');
    const spinner = element('span', 'cr-ui-spinner');
    spinner.setAttribute('aria-hidden', 'true');
    button.replaceChildren(spinner, document.createTextNode(label));
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    return () => {
      button.replaceChildren(...previousChildren);
      button.disabled = wasDisabled;
      if (previousBusy === null) button.removeAttribute('aria-busy');
      else button.setAttribute('aria-busy', previousBusy);
    };
  }

  window.crUi = {
    confirm: dialog,
    info: options => dialog({ ...options, information: true }),
    notify,
    setBusy,
    enhanceSelects,
    refreshSelect,
  };
  enhanceSelects();
})();

// La dernière recherche Radar peut être une adresse. Seul un relevé du
// téléphone peut produire le point bleu et son cercle de précision.
window.crGps = (() => {
  const labels = {
    fr:['Ma position','Centre de recherche','Position approximative','Localisation refusée','Position indisponible'],
    es:['Mi ubicación','Centro de búsqueda','Ubicación aproximada','Ubicación denegada','Ubicación no disponible'],
    it:['La mia posizione','Centro di ricerca','Posizione approssimativa','Posizione negata','Posizione non disponibile']
  }[document.documentElement.lang] || [];
  let pending, last, circle;
  function fresh() {
    if (pending) return pending;
    const geo = navigator.geolocation;
    if (!geo) return Promise.reject({code:2});
    pending = new Promise((resolve,reject) => {
      let best, watch, done = false;
      const timer = setTimeout(() => finish({code:3}), 12000);
      function finish(error) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (watch != null) geo.clearWatch(watch);
        if (!best || error?.code === 1) return reject(error);
        last = {...best, at:Date.now()};
        resolve(best);
      }
      function sample(p) {
        if (done) return;
        const {latitude:lat, longitude:lon, accuracy} = p.coords;
        if (!Number.isFinite(lat) || Math.abs(lat)>90 || !Number.isFinite(lon) || Math.abs(lon)>180 ||
            (Number.isFinite(p.timestamp) && Date.now()-p.timestamp>15000)) {
          if (!geo.watchPosition) finish({code:2});
          return;
        }
        const meters = Number.isFinite(accuracy) && accuracy>=0 ? accuracy : Infinity;
        if (!best || meters <= best.meters) best = {lat,lon,meters};
        if (meters<=50 || !geo.watchPosition) finish();
      }
      const options = {enableHighAccuracy:true,maximumAge:0,timeout:12000};
      try {
        if (geo.watchPosition) {
          watch = geo.watchPosition(sample,finish,options);
          if (done) geo.clearWatch(watch);
        } else geo.getCurrentPosition(sample,finish,options);
      } catch { finish({code:2}); }
    }).finally(() => { pending = null; });
    return pending;
  }
  function draw() {
    if (!window.map) return;
    window.userMarker?.remove();
    circle?.remove();
    if (!last) return;
    const {lat,lon} = last;
    const radius = Number.isFinite(last.meters) ? Math.ceil(last.meters) : 0;
    const color = '#2474ed';
    const title = (last.meters<=50 ? labels[0] : labels[2]) +
      (radius ? ' · ± '+radius+' m' : '');
    if (radius) circle = L.circle([lat,lon],{radius,color,weight:1,fillOpacity:0.12,interactive:false}).addTo(map);
    const icon = L.divIcon({className:'',iconSize:[18,18],iconAnchor:[9,9],
      html:'<div style="width:18px;height:18px;box-sizing:border-box;background:'+color+';border:3px solid white;border-radius:50%;box-shadow:0 1px 5px #0007"></div>'});
    window.userMarker = L.marker([lat,lon],{icon,title,zIndexOffset:1000}).addTo(map).bindPopup(title);
    if (last.meters>50) crUi.notify({title});
  }
  async function recenter(update) {
    const button = document.querySelector('.cr-map-center');
    if (!window.map || button.disabled) return;
    button.disabled = true;
    button.setAttribute('aria-busy','true');
    try {
      const point = await fresh();
      if (pageActuelle()!=='map') return;
      map.setView([point.lat,point.lon],Math.max(14,map.getZoom()));
      draw();
      update(point);
    } catch (error) {
      crUi.notify({type:'error',title:labels[error.code===1 ? 3 : 4]});
    } finally {
      button.disabled = false;
      button.removeAttribute('aria-busy');
    }
  }
  async function onMapOpen() {
    if (last && Date.now()-last.at<30000) { draw(); return; }
    try {
      const permission = await navigator.permissions?.query({name:'geolocation'});
      if (permission?.state !== 'granted' || pageActuelle()!=='map') return;
      const point = await fresh();
      if (pageActuelle()!=='map' || !window.map) return;
      draw();
      if (!Number.isFinite(window.la)) map.setView([point.lat,point.lon],14);
    } catch { /* Le bouton de recentrage permet de réessayer. */ }
  }
  return {fresh,draw,recenter,onMapOpen};
})();
