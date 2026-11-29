(() => {
  'use strict';

  const tabs = ['map', 'radar', 'trajet', 'analyse'];
  const header = document.querySelector('header');
  const root = document.documentElement;
  const touchScreen = matchMedia('(pointer: coarse)');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const interactive = [
    'button', 'a', 'input', 'select', 'textarea', 'label', 'summary', '[contenteditable]',
    '[role="button"]', '[role="combobox"]', '[role="slider"]', '[role="listbox"]', '[onclick]',
    '.nav-bar', '.cr-map-wrap', '.leaflet-container', '.cr-trip-compare-map',
    '#analyseGraphContainer', 'canvas', '.seg', '.fuels', '.radii', '#trajetReperes',
  ].join(',');
  const overlays = 'dialog[open], .modal.on, .side-menu.on, .overlay.on, .ctx-menu, .cr-ui-select-list:not([hidden]), #crGuide:not([hidden])';
  let gesture;
  let animationTimer;

  const offset = (page, x) => page.style.setProperty('--cr-swipe-x', x + 'px');
  const pageFor = name => document.getElementById('page-' + name);

  function clearIncoming() {
    const incoming = gesture?.incoming;
    if (!incoming) return;
    incoming.classList.remove('cr-swipe-preview', 'cr-swipe-moving', 'cr-swipe-settle');
    incoming.style.removeProperty('--cr-swipe-x');
    incoming.style.removeProperty('--cr-swipe-top');
    incoming.inert = false;
    gesture.incoming = null;
    gesture.next = null;
  }

  function reset() {
    clearTimeout(animationTimer);
    if (!gesture) return;
    clearIncoming();
    gesture.page.classList.remove('cr-swipe-moving', 'cr-swipe-settle');
    gesture.page.style.removeProperty('--cr-swipe-x');
    root.classList.remove('cr-swipe-active');
    gesture = undefined;
  }

  function track(x) {
    const direction = x < 0 ? 1 : -1;
    const next = tabs[gesture.index + direction];
    if (next !== gesture.next) {
      clearIncoming();
      if (next) {
        gesture.next = next;
        gesture.incoming = pageFor(next);
        const top = header.getBoundingClientRect().bottom - (crTabScroll.get(next) || 0);
        gesture.incoming.style.setProperty('--cr-swipe-top', top + 'px');
        gesture.incoming.inert = true;
        gesture.incoming.classList.add('cr-swipe-preview', 'cr-swipe-moving');
      }
    }
    const distance = next ? x : x * 0.18;
    offset(gesture.page, distance);
    if (gesture.incoming) offset(gesture.incoming, direction * gesture.width + distance);
  }

  function finish(commit) {
    if (!gesture?.horizontal) return reset();
    const {page, incoming, next, width, dx} = gesture;
    const target = commit ? next : null;
    const complete = () => {
      reset();
      if (target && !document.querySelector(overlays)) showPage(target, {swipe: true});
    };
    gesture.settling = true;
    if (reducedMotion.matches) return complete();
    page.classList.add('cr-swipe-settle');
    incoming?.classList.add('cr-swipe-settle');
    const direction = dx < 0 ? 1 : -1;
    offset(page, target ? -direction * width : 0);
    if (incoming) offset(incoming, target ? 0 : direction * width);
    animationTimer = setTimeout(complete, 245);
  }

  document.addEventListener('touchstart', event => {
    if (gesture?.settling) return;
    if (gesture) reset();
    if (!touchScreen.matches || event.touches.length !== 1 || document.querySelector(overlays)) return;
    const index = tabs.indexOf(pageActuelle());
    if (index === -1 || !(event.target instanceof Element) || event.target.closest(interactive)) return;
    const page = pageFor(tabs[index]);
    if (!header.contains(event.target) && !page.contains(event.target)) return;
    const touch = event.touches[0];
    const width = root.clientWidth;
    // Laisser les bords du système disponibles pour les gestes du navigateur et du téléphone.
    if (touch.clientX < 24 || touch.clientX > width - 24) return;
    gesture = {index, page, width, id: touch.identifier, x: touch.clientX, y: touch.clientY,
      dx: 0, start: performance.now(), next: null, horizontal: false};
  }, {passive: true});

  document.addEventListener('touchmove', event => {
    if (!gesture || gesture.settling) return;
    if (event.touches.length !== 1 || document.querySelector(overlays)) return reset();
    const touch = event.touches[0];
    if (touch.identifier !== gesture.id) return reset();
    const x = touch.clientX - gesture.x;
    const y = touch.clientY - gesture.y;
    if (!gesture.horizontal) {
      if (Math.max(Math.abs(x), Math.abs(y)) < 12) return;
      if (!event.cancelable || Math.abs(x) < Math.abs(y) * 1.4) return reset();
      gesture.horizontal = true;
      root.classList.add('cr-swipe-active');
      gesture.page.classList.add('cr-swipe-moving');
    }
    if (event.cancelable) event.preventDefault();
    gesture.dx = x;
    if (reducedMotion.matches) gesture.next = tabs[gesture.index + (x < 0 ? 1 : -1)];
    else track(x);
  }, {passive: false});

  document.addEventListener('touchend', event => {
    if (!gesture || gesture.settling) return;
    const touch = Array.from(event.changedTouches).find(item => item.identifier === gesture.id);
    if (!touch) return;
    const distance = Math.abs(gesture.dx);
    const duration = performance.now() - gesture.start;
    const threshold = Math.max(68, Math.min(120, gesture.width * 0.22));
    const quickSwipe = distance >= 48 && duration < 260 && distance / Math.max(duration, 1) > 0.35;
    finish(gesture.next && (distance >= threshold || quickSwipe));
  }, {passive: true});

  document.addEventListener('touchcancel', reset);
  window.addEventListener('resize', reset);
  window.addEventListener('cr-page-shown', reset);
  document.querySelector('.nav-btn.active')?.setAttribute('aria-current', 'page');
})();
