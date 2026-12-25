'use strict';
/* Keeps the signed-in account's list in Supabase (table: registers, see supabase-setup.sql).
   The browser copy is always written first, so work continues without internet and is sent later. */

/** Text form that does not depend on the order of keys. */
const canon = v => v === undefined ? '' : JSON.stringify(v, (k, x) => x && typeof x === 'object' && !Array.isArray(x)
  ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a < b ? -1 : 1)) : x);
const isObj = x => x && typeof x === 'object' && !Array.isArray(x);
const isIdList = x => Array.isArray(x) && x.every(i => i && i.id);

/** Combine two edited copies of the same original. Only when both changed the same thing does one win. */
function merge3(base, mine, theirs, mineWins) {
  const m = canon(mine), t = canon(theirs), b = canon(base);
  if (m === t || t === b) return mine;
  if (m === b) return theirs;
  if (mine === undefined) return theirs; // an edit beats a delete
  if (theirs === undefined) return mine;
  if (isIdList(mine) && isIdList(theirs)) {
    const map = l => new Map((isIdList(l) ? l : []).map(x => [x.id, x])), B = map(base), M = map(mine), T = map(theirs);
    return [...new Set([...T.keys(), ...M.keys()])].map(id => merge3(B.get(id), M.get(id), T.get(id), mineWins)).filter(x => x !== undefined);
  }
  if (isObj(mine) && isObj(theirs)) {
    const out = {};
    for (const k of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
      const v = merge3(base?.[k], mine[k], theirs[k], mineWins);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  return mineWins ? mine : theirs;
}

const cloud = (() => {
  let rev = 0, base = null, running = null, again = false, timer = 0, retry = 0, last = 0;
  let status = '', problem = false;
  const table = () => auth.client.from('registers');
  const clone = x => JSON.parse(JSON.stringify(x));
  const same = (a, b) => canon({ ...a, updatedAt: 0 }) === canon({ ...b, updatedAt: 0 });
  /** What is sent: everything except a New video page that is still empty. */
  const body = () => ({ ...S, videos: S.videos.filter(v => !isBlank(v)) });
  const remember = () => idb('readwrite', s => s.put({ rev, base }, 'cloud:' + auth.uid)).catch(console.error);
  const say = (text, bad = false) => { status = text; problem = bad; renderAccount(); };
  const ok = r => { if (r.error) throw r.error; return r.data; };
  const row = async cols => ok(await table().select(cols).eq('user_id', auth.uid).abortSignal(AbortSignal.timeout(15000)).maybeSingle());

  function explain(e) {
    if (['42P01', 'PGRST205', '42501'].includes(e.code)) return 'Not saved online: run supabase-setup.sql in your Supabase project.';
    if (e.message === 'unreadable') return 'The list in your account could not be read, so it was left alone.';
    if (e.code) return `Not saved online: ${e.message}`;
    return 'No connection. Saved in this browser and will be sent later.';
  }
  function apply(next) {
    if (same(next, body())) return;
    for (const v of next.videos) if (!next.folders.some(f => f.id === v.folder)) next.folders.push({ id: v.folder, name: 'Recovered' });
    const editing = ui.open && canon(vid(ui.open));
    S = { ...next, videos: [...next.videos, ...S.videos.filter(isBlank)], updatedAt: Date.now() };
    localStorage.setItem(storeKey, JSON.stringify(S));
    undoCopy = null; hideToast(); scheduleDisk(); render();
    // Leave the open page alone while someone is typing in it
    if (ui.open && canon(vid(ui.open)) !== editing && !document.activeElement?.matches('#drawer input:not([type=checkbox]),#drawer textarea')) drawDrawer();
  }
  async function run() {
    if (!(await auth.client.auth.getSession()).data.session) throw new Error('no session');
    for (let i = 0; i < 6; i++) {
      const head = await row('rev');
      let doc;
      if (!head) {
        doc = clone(body());
        const r = await table().insert({ user_id: auth.uid, data: doc, rev: 1 }).abortSignal(AbortSignal.timeout(30000));
        if (r.error?.code === '23505') continue; // another computer was first
        ok(r); rev = 1;
      } else {
        if (head.rev !== rev || !base) {
          const full = await row('data,rev');
          if (!full || !valid(full.data)) throw new Error('unreadable');
          apply(clone(merge3(base || undefined, body(), full.data, S.updatedAt >= (full.data.updatedAt || 0))));
          base = full.data; rev = full.rev; await remember();
        }
        if (same(body(), base)) return;
        doc = clone(body());
        const sent = ok(await table().update({ data: doc, rev: rev + 1, updated_at: new Date().toISOString() }).eq('user_id', auth.uid).eq('rev', rev).select('rev').abortSignal(AbortSignal.timeout(30000)));
        if (!sent.length) continue; // changed on another computer meanwhile: combine and try again
        rev++;
      }
      base = doc; await remember();
      return;
    }
    throw new Error('busy');
  }
  function sync() {
    if (!auth.uid) return Promise.resolve();
    clearTimeout(timer); clearTimeout(retry); timer = 0;
    if (running) { again = true; return running; }
    running = (async () => {
      say('Saving to your account…');
      do { again = false; await run(); } while (again);
      last = Date.now(); say('Saved to your account');
    })().catch(e => {
      if (e.code || e.message === 'unreadable') console.error(e);
      say(explain(e), true); retry = setTimeout(sync, 60000);
    }).finally(() => { running = null; });
    return running;
  }
  function later() { if (auth.uid) { clearTimeout(timer); timer = setTimeout(sync, 3000); } }

  /** Load this account's list before anything is shown. */
  async function open() {
    storeKey = KEY + ':' + auth.uid;
    const saved = await idb('readonly', s => s.get('cloud:' + auth.uid)).catch(() => null);
    if (saved) ({ rev, base } = saved);
    if (localStorage.getItem(storeKey)) { S = load(); return; }
    auth.wait('Opening your list…');
    let found = null;
    try { found = await row('data,rev'); } catch (e) { console.error(e); }
    if (found && valid(found.data)) { S = found.data; base = clone(found.data); rev = found.rev; await remember(); }
    else if (!found && !localStorage.getItem(KEY + '-claimed')) {
      // First account on this browser: it takes over the list made before login existed
      S = load(KEY);
      if (S.videos.length) {
        localStorage.setItem(KEY + '-claimed', auth.uid);
        const h = await idb('readonly', s => s.get('root')).catch(() => null);
        if (h) await idb('readwrite', s => s.put(h, rootKey()));
      }
    } else S = blank();
    S.owner = auth.uid;
    localStorage.setItem(storeKey, JSON.stringify(S));
    auth.wait(null);
  }
  window.addEventListener('online', () => { if (auth.uid) sync(); });
  document.addEventListener('visibilitychange', () => {
    if (!auth.uid || !last && !problem) return;
    if (document.hidden ? timer : Date.now() - last > 15000) sync();
  });
  return { open, sync, later, get status() { return status; }, get problem() { return problem; } };
})();
