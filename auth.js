'use strict';
/* Log in and sign up page, using Supabase Auth. Settings are in supabase-config.js. */
/* Thumbnails behind the login card, from the posters folder. Add a file there and its name here; WIDE ones are 16:9, the rest 9:16. */
(() => {
  const WIDE = ['titanic', 'sea-link'];
  const POSTERS = ['rumble-strips', 'wrong-blood', 'train-accident', 'titanic', 'welding', 'race-lanes', 'pimple', 'kalpana-chawla', 'cave-747', 'tooth-germ', 'sea-link', 'train-robbery', 'india-centre', 'tooth-decay', 'bihar-1981'];
  const COLS = 13, EACH = 7, wall = document.querySelector('.auth-bg .wall');
  // Neighbouring columns show different posters. Each column holds its posters twice, so the drift loops without a jump.
  // Lazy: nothing downloads when already logged in.
  wall.innerHTML = Array.from({ length: COLS }, (_, c) => {
    const imgs = Array.from({ length: EACH }, (_, i) => POSTERS[(c * EACH + i) % POSTERS.length])
      .map(p => `<img src="posters/${p}.jpg" alt="" loading="lazy"${WIDE.includes(p) ? ' class="wide"' : ''}>`).join('');
    return `<div class="col" style="--i:${c - (COLS - 1) / 2};--at:${(c * 0.37 % 1).toFixed(2)}"><div class="strip">${imgs}${imgs}</div></div>`;
  }).join('');
  // The wall turns a little towards the mouse
  if (matchMedia('(hover: hover) and (prefers-reduced-motion: no-preference)').matches) addEventListener('pointermove', e => {
    if (document.documentElement.dataset.auth !== 'locked') return;
    wall.style.setProperty('--ry', ((e.clientX / innerWidth - .5) * 7).toFixed(2));
    wall.style.setProperty('--rx', ((.5 - e.clientY / innerHeight) * 5).toFixed(2));
  }, { passive: true });
})();
const auth = (() => {
  const STORE = 'mr-informative-auth', PASTED = 'mr-informative-supabase-key';
  const root = document.documentElement, box = document.querySelector('#auth');
  const cfg = window.SUPABASE_CONFIG || {}, url = String(cfg.url || '').trim().replace(/\/+$/, ''), fileKey = String(cfg.key || '').trim();
  let key = fileKey || localStorage.getItem(PASTED) || '', on = false;
  const page = location.origin + location.pathname;
  let client = null, email = '', uid = '', open = false, waiting = [], recovering = false;

  const stored = () => { try { return JSON.parse(localStorage.getItem(STORE))?.user || null; } catch { return null; } };
  function unlock(user) {
    if (open) return;
    open = true; email = user?.email || ''; uid = user?.id || ''; root.dataset.auth = 'open'; box.innerHTML = '';
    waiting.forEach(fn => fn()); waiting = [];
  }
  function secretKey(key) {
    if (/^sb_secret_/.test(key)) return true;
    try { return JSON.parse(atob(key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role === 'service_role'; } catch { return false; }
  }
  function explain(e) {
    const known = {
      invalid_credentials: 'The email or password is wrong.',
      email_not_confirmed: 'Confirm your email first. Open the link Supabase sent you, then log in.',
      user_already_exists: 'This email already has an account. Log in instead.',
      email_exists: 'This email already has an account. Log in instead.',
      signup_disabled: 'New accounts are turned off in your Supabase project.',
      over_email_send_rate_limit: 'Too many emails were sent. Wait a while and try again.',
      over_request_rate_limit: 'Too many tries. Wait a few minutes and try again.',
      same_password: 'Choose a password different from the old one.'
    };
    if (known[e.code]) return known[e.code];
    if (e.name === 'AuthRetryableFetchError' || e instanceof TypeError) return 'Could not reach Supabase. Check your internet connection.';
    if (/api key/i.test(e.message)) return 'Supabase did not accept the publishable key.';
    return e.message || 'Something went wrong. Try again.';
  }

  const VIEWS = {
    in: { tabs: true, sub: 'Employee login', button: 'Log in', fields: ['email', 'current-password'], links: [['forgot', 'Forgot password?']] },
    up: { tabs: true, sub: 'Register as a new user', button: 'Sign up', fields: ['email', 'new-password'], links: [] },
    forgot: { title: 'Reset your password', button: 'Send reset link', fields: ['email'], links: [['in', 'Back to log in']] },
    reset: { title: 'Choose a new password', button: 'Save password', fields: ['new-password'], links: [] }
  };
  function show(view, msg = '', good = false) {
    const v = VIEWS[view], old = box.querySelector('[name=email]')?.value || '';
    root.dataset.auth = 'locked';
    box.innerHTML = `<form class="auth-card"><span class="logo"><img src="logo.png?v=3" alt="" width="56" height="56"></span>
      <h1>${v.title || 'Mr Informative'}</h1><p class="sub">${v.sub || 'Mr Informative employee login'}</p>
      ${v.tabs ? `<div class="auth-tabs">${[['in', 'Log in'], ['up', 'Sign up']].map(([id, t]) => `<button type="button" data-view="${id}" aria-pressed="${id === view}">${t}</button>`).join('')}</div>` : ''}
      <p class="auth-msg" role="alert"></p>
      ${v.fields.includes('email') ? '<label class="field"><span>Email</span><input type="email" name="email" autocomplete="username" required></label>' : ''}
      ${v.fields.filter(f => f !== 'email').map(f => `<label class="field"><span>Password${f === 'new-password' ? ' (at least 8 characters)' : ''}</span><input type="password" name="password" autocomplete="${f}" required${f === 'new-password' ? ' minlength="8"' : ''}></label>
      <label class="chk"><input type="checkbox" class="tick" data-show>Show password</label>`).join('')}
      <button class="primary">${v.button}</button>
      ${v.links.length ? `<div class="auth-links">${v.links.map(([id, t]) => `<button type="button" class="quiet" data-view="${id}">${t}</button>`).join('')}</div>` : ''}</form>`;
    const form = box.firstElementChild;
    if (form.email) form.email.value = old;
    say(msg, good);
    form.querySelectorAll('[data-view]').forEach(b => { b.onclick = () => show(b.dataset.view); });
    const eye = form.querySelector('[data-show]');
    if (eye) eye.onchange = () => { form.password.type = eye.checked ? 'text' : 'password'; };
    form.onsubmit = async e => {
      e.preventDefault();
      if (!client) return setup({ view, mail: form.email?.value.trim(), password: form.password?.value });
      const b = form.querySelector('.primary');
      b.disabled = true; b.textContent = 'Please wait…'; say('');
      try { await submit(view, form.email?.value.trim(), form.password?.value); }
      catch (err) {
        if (/api key/i.test(err.message) && !fileKey) { localStorage.removeItem(PASTED); client = null; return setup({ view, mail: form.email?.value.trim(), password: form.password?.value }, explain(err) + ' Paste it again.'); }
        say(explain(err));
      }
      if (form.isConnected) { b.disabled = false; b.textContent = v.button; }
    };
    (form.email && !form.email.value ? form.email : form.password || form.email).focus();
  }
  function say(msg, good) {
    const p = box.querySelector('.auth-msg');
    if (p) { p.textContent = msg; p.classList.toggle('good', !!good); }
  }
  const check = r => { if (r.error) throw r.error; return r.data; };
  async function submit(view, mail, password) {
    if (view === 'in') unlock(check(await client.auth.signInWithPassword({ email: mail, password })).user);
    else if (view === 'up') {
      const d = check(await client.auth.signUp({ email: mail, password, options: { emailRedirectTo: page } }));
      if (d.session) unlock(d.user);
      else show('in', 'Almost done. Open the link in the email Supabase sent you, then log in here. If you already have an account, just log in.', true);
    } else if (view === 'forgot') {
      check(await client.auth.resetPasswordForEmail(mail, { redirectTo: page }));
      show('in', 'If this email has an account, a reset link is on its way.', true);
    } else {
      const d = check(await client.auth.updateUser({ password }));
      recovering = false; unlock(d.user);
    }
  }

  /** First log in or sign up in this browser: ask for the project's publishable key, check it, remember it, then carry on. */
  function setup(next, msg = '') {
    root.dataset.auth = 'locked';
    box.innerHTML = `<form class="auth-card"><span class="logo"><img src="logo.png?v=3" alt="" width="56" height="56"></span>
      <h1>Connect Supabase</h1><p class="sub">Needed once in this browser. Then your ${next.view === 'up' ? 'sign up' : next.view === 'in' ? 'log in' : 'request'} continues.</p>
      <ol><li>Open <a href="https://supabase.com/dashboard/project/_/settings/api-keys" target="_blank" rel="noopener">API Keys in Supabase</a> and choose your project.</li><li>Copy the <b>publishable key</b>. It starts with sb_publishable_.</li><li>Paste it here.</li></ol>
      <p class="auth-msg" role="alert"></p>
      <label class="field"><span>Publishable key</span><input name="key" autocomplete="off" spellcheck="false" required></label>
      <button class="primary">Continue</button>
      <div class="auth-links"><button type="button" class="quiet" data-back>Back</button></div></form>`;
    const form = box.firstElementChild, b = form.querySelector('.primary');
    say(msg);
    form.querySelector('[data-back]').onclick = () => show(next.view);
    form.onsubmit = async e => {
      e.preventDefault();
      const k = form.key.value.trim();
      if (secretKey(k)) { form.key.value = ''; return say('That is a secret key. Use the publishable key instead.'); }
      b.disabled = true; say('');
      try {
        const r = await fetch(url + '/auth/v1/settings', { headers: { apikey: k }, signal: AbortSignal.timeout(15000) });
        if (r.ok) { key = k; localStorage.setItem(PASTED, k); connect(next.view); resume(next); return; }
        say(r.status === 401 || r.status === 403 ? 'Supabase did not accept this key. Copy the whole publishable key from the right project.' : `Supabase answered with an error (${r.status}). Try again in a minute.`);
      } catch { say('Could not reach Supabase. Check your internet connection.'); }
      b.disabled = false;
    };
    form.key.focus();
  }
  function start() {
    if (!url) { unlock(null); return; }
    if (!/^https?:\/\/[^/]+$/.test(url)) return fail('The url in supabase-config.js should look like https://abcdefgh.supabase.co');
    if (!key) return show('in');
    if (secretKey(key)) return fail('supabase-config.js has a secret key. Replace it with the publishable (or anon) key, and create a new secret key in Supabase, because this one has been exposed to the browser.');
    if (!window.supabase) return fail('vendor/supabase.js did not load. Check that the file is in the project folder.');
    connect('in');
  }
  function resume(next) {
    const form = box.querySelector('form');
    if (open || !form) return;
    if (form.email) form.email.value = next.mail;
    if (form.password) form.password.value = next.password;
    form.requestSubmit();
  }
  function connect(first) {
    on = true;
    const hash = new URLSearchParams(location.hash.slice(1)); // email links come back with details here
    recovering = hash.get('type') === 'recovery';
    client = window.supabase.createClient(url, key, { auth: { storageKey: STORE } });
    client.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') { recovering = true; show('reset'); }
      else if (event === 'SIGNED_OUT') { if (open) location.reload(); }
      else if (session && !recovering) unlock(session.user);
      else if (event === 'INITIAL_SESSION' && open && !stored()) location.reload();
    });
    if (hash.get('error_code')) {
      history.replaceState(null, '', page);
      show('in', hash.get('error_code') === 'otp_expired' ? 'That email link has expired or was already used. Ask for a new one.' : hash.get('error_description') || 'That email link did not work.');
    } else if (recovering) show('reset');
    else if (stored()) unlock(stored()); // signed in before: open at once, also without internet
    else show(first);
  }
  function fail(msg) {
    root.dataset.auth = 'locked';
    box.innerHTML = '<div class="auth-card"><h1>Login needs attention</h1><p></p></div>';
    box.querySelector('p').textContent = msg;
  }
  /** Hold the portal back while the list loads; null shows it again. */
  function wait(msg) {
    root.dataset.auth = msg ? 'locked' : 'open';
    box.innerHTML = msg ? '<div class="auth-card"><p role="status"></p></div>' : '';
    if (msg) box.querySelector('p').textContent = msg;
  }
  async function signOut() {
    // Without internet the library keeps retrying, so wait 3 seconds at most
    await Promise.race([client.auth.signOut({ scope: 'local' }).catch(() => {}), new Promise(r => setTimeout(r, 3000))]);
    localStorage.removeItem(STORE); // also when there is no internet
    location.reload();
  }
  return { start, signOut, wait, get client() { return client; }, get uid() { return uid; }, ready: fn => { open ? fn() : waiting.push(fn); }, get on() { return on; }, get email() { return email; } };
})();
auth.start();
