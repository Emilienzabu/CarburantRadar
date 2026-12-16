(() => {
  const storageKey = 'cr_guest_credits_token';
  let pending;
  let guest;
  try { guest = localStorage.getItem(storageKey); } catch {}
  const current = () => window.getToken() || guest;
  async function ensure() {
    if (current()) return current();
    if (!pending) {
      pending = (async () => {
        const response = await fetch(window.PROXY + '/plus/guest', {
          method:'POST', headers:{'Content-Type':'application/json'}, body:'{}', signal:AbortSignal.timeout(10000),
        });
        if (!response.ok) throw new Error('guest_unavailable');
        const {token} = await response.json();
        if (!/^guest\.[a-f0-9]{64}\.[a-f0-9]{64}$/.test(token)) throw new Error('guest_unavailable');
        guest = token;
        try { localStorage.setItem(storageKey, token); } catch {}
        window.dispatchEvent(new Event('cr-account-updated'));
        return current();
      })().finally(() => { pending = null; });
    }
    return pending;
  }
  window.crCreditIdentity = {current, ensure};
})();
