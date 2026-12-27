'use strict';
/* Mr Informative – video register. No build step, no dependencies.
   Data lives in localStorage and, once a video folder is connected,
   is also saved there as mr-informative-tracker.json. */

const KEY = 'mr-informative-register';
const DATA_FILE = 'mr-informative-tracker.json';
const PLATFORMS = [['yt', 'YouTube'], ['ig', 'Instagram'], ['sc', 'Snapchat'], ['fb', 'Facebook']];
const FIXED_STEPS = ['script', 'render'];
const VIDEO_EXT = /\.(mp4|mov|mkv|webm|avi|m4v)$/i;

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const words = s => (s.trim().match(/\S+/g) || []).length;

/* ---------- icons and effects ---------- */
const icon = d => `<svg class="ico" viewBox="0 0 20 20" aria-hidden="true"><path d="${d}"/></svg>`;
const ICONS = {
  all: icon('M3 4h14v12H3zM8.3 7.4v5.2l4.2-2.6z'),
  folder: icon('M2.8 15.5v-11h5l1.8 2.2h7.6v8.8z'),
  add: icon('M10 4.5v11M4.5 10h11')
};
const MARKS = {
  yt: '<path class="f" d="M8 5.2v13.6L19 12z"/>',
  ig: '<rect x="3" y="3" width="18" height="18" rx="5.5"/><circle cx="12" cy="12" r="4.2"/><circle class="f" cx="17" cy="7" r="1.3"/>',
  sc: '<path class="f" d="M12 2.5c3.2 0 5.2 2.3 5.2 5.3v2.4l1.9-.4.5 1.3-2 1.2c.7 2 2 3.200 3.900 3.800-.3 1.200-1.500 1.400-2.900 1.600l-.6 1.500c-1.600-.3-2.700 0-3.600.8-1.500 1.300-3.300 1.300-4.800 0-.9-.8-2-1.100-3.600-.8l-.6-1.500c-1.400-.2-2.600-.4-2.900-1.600 1.900-.6 3.200-1.800 3.900-3.800l-2-1.200.5-1.300 1.900.4V7.800c0-3 2-5.300 5.200-5.300z"/>',
  fb: '<path class="f" d="M13.700 22v-8.300h2.900l.5-3.500h-3.400V8c0-1.100.4-1.800 1.900-1.800h1.700V3.100C16.900 3 15.900 3 15 3c-2.900 0-4.900 1.700-4.900 4.700v2.500H7v3.500h3.100V22z"/>'
};
const mark = p => `<svg class="mark ${p}" viewBox="0 0 24 24" aria-hidden="true">${MARKS[p]}</svg>`;
const calm = matchMedia('(prefers-reduced-motion:reduce)');
// The light on the platform cards, the video rows and the login card follows the pointer
document.addEventListener('pointermove', e => {
  const el = e.target.closest?.('.platforms button,#list tbody tr:not(.group),.auth-card');
  if (!el) return;
  const r = el.getBoundingClientRect();
  el.style.setProperty('--x', e.clientX - r.left + 'px'); el.style.setProperty('--y', e.clientY - r.top + 'px');
}, { passive: true });
const meters = box => [...box.querySelectorAll('.meter i')].map(i => i.style.width);
/** The page is redrawn after every change, so slide each bar from its old length to the new one. */
function slideMeters(box, old) {
  if (calm.matches) return;
  box.querySelectorAll('.meter i').forEach((i, n) => {
    const from = old[n] || '0%', to = i.style.width;
    if (from !== to) i.animate([{ width: from }, { width: to }], { duration: 700, easing: 'cubic-bezier(.2,.8,.2,1)' });
  });
}
const flash = (sel, cls) => document.querySelector(sel)?.classList.add(cls);

/* ---------- dark and light theme ---------- */
const themeNow = () => document.documentElement.dataset.theme;
function setTheme(t) {
  document.documentElement.dataset.theme = t === 'light' ? 'light' : 'dark';
  document.querySelectorAll('.themes button').forEach(b => b.setAttribute('aria-pressed', b.dataset.id === themeNow()));
}
setTheme(themeNow());

/* ---------- state ---------- */
const blank = () => ({
  v: 1, updatedAt: 0,
  steps: [{ id: 'script', name: 'Script' }, { id: 'render', name: 'Rendered' }],
  folders: [{ id: 'main', name: 'Main videos' }], videos: []
});
function valid(d) {
  return d && d.v === 1 && Array.isArray(d.videos) && Array.isArray(d.steps) && Array.isArray(d.folders) && d.folders.length
    && d.videos.every(v => v && v.id && v.steps && v.up && d.folders.some(f => f.id === v.folder))
    && FIXED_STEPS.every(id => d.steps.some(s => s.id === id));
}
let storeKey = KEY; // each account has its own copy: KEY:<account id>
const rootKey = () => auth.uid ? 'root:' + auth.uid : 'root';
function load(from = storeKey) {
  const raw = localStorage.getItem(from);
  if (!raw) return blank();
  try { const d = JSON.parse(raw); if (valid(d)) return d; } catch {}
  localStorage.setItem(from + '-damaged', raw); // never silently discard
  return blank();
}
let S = blank();
const PER_PAGE = 10;
const ui = { page: 0, folder: 'all', filter: 'all', platform: null, q: '', desc: true, open: null, last: null };
let undoCopy = null;

function save() {
  S.updatedAt = Date.now();
  if (auth.uid) S.owner = auth.uid;
  try { localStorage.setItem(storeKey, JSON.stringify(S)); }
  catch { toast('Browser storage is full. Download a backup from Columns and backup.'); }
  scheduleDisk(); cloud.later();
}
/** Change state, save, redraw; with a message the change can be undone. */
function mutate(fn, msg) {
  const before = msg ? JSON.stringify(S) : null;
  fn(); save(); undoCopy = before; render();
  if (msg) toast(msg, true); else hideToast();
}
let toastTimer;
const toastEl = $('#toast'); // it moves between dialogs, so keep hold of it
function toast(msg, undo, openId) {
  const t = toastEl;
  t.innerHTML = esc(msg) + (undo ? '<button data-act="undo">Undo</button>' : '') + (openId ? `<button data-act="open" data-id="${esc(openId)}">Open</button>` : '');
  // Dialogs sit in the top layer; move the toast into the open one so it stays clickable.
  const host = [...document.querySelectorAll('dialog[open]')].pop() || document.body;
  if (t.matches(':popover-open')) t.hidePopover();
  host.append(t); t.showPopover();
  clearTimeout(toastTimer); toastTimer = setTimeout(hideToast, 7000);
}
function hideToast() {
  const t = toastEl;
  if (t.matches(':popover-open')) t.hidePopover();
  if (t.parentNode !== document.body) document.body.append(t);
}

/* Rendered videos are named v1.mp4, v2.mp4 … Entries linked to any other file are hidden, not deleted. */
const vNumber = name => { const m = name.match(/^\s*v[\s_-]*0*(\d{1,5})(?![\da-z])/i); return m && +m[1] > 0 ? +m[1] : null; };
/** "V345" or "v345 - Taj Mahal" typed as a title: the number and what is left of the title. */
function splitV(title) {
  const no = vNumber(title);
  return no && { no, rest: title.replace(/^\s*v[\s_-]*\d+[\s\-–—_:.)]*/i, '').trim() };
}
const isOther = v => !!v.path && !v.keep && !v.path.split(/[\\/]/).some(vNumber);
const shown = () => S.showOther ? S.videos : S.videos.filter(v => !isOther(v));
function shownFolders() {
  const has = new Set(shown().map(v => v.folder)), any = new Set(S.videos.map(v => v.folder));
  const l = S.folders.filter(f => has.has(f.id) || !any.has(f.id));
  return l.length ? l : S.folders.slice(0, 1);
}
const vid = id => S.videos.find(v => v.id === id);
const folderName = id => S.folders.find(f => f.id === id)?.name || '';
const nextNo = f => Math.max(0, ...shown().filter(v => v.folder === f).map(v => v.no)) + 1;
const up = (v, p) => v.up[p] || (v.up[p] = {});
const isReady = (v, p) => !!v.steps.render && !v.up[p]?.done && !v.up[p]?.skip;
const allPosted = v => PLATFORMS.some(([p]) => v.up[p]?.done) && PLATFORMS.every(([p]) => v.up[p]?.done || v.up[p]?.skip);
/** Every step ticked and posted on every planned platform. */
const isComplete = v => S.steps.every(s => v.steps[s.id]) && allPosted(v);
const existsToast = (f, no) => { const x = shown().find(v => v.folder === f && v.no === no); toast(`v${no} already exists in ${folderName(f)}${x.title.toLowerCase() === 'v' + no ? '' : ': ' + x.title}.`, false, x.id); };
const taken = (f, no, except) => shown().some(v => v.folder === f && v.no === no && v.id !== except);
function newVideo(o) {
  const v = { id: uid(), no: 1, title: '', folder: S.folders[0].id, of: null, steps: {}, up: {}, script: '', notes: '', path: '', created: today(), ...o };
  S.videos.push(v); return v;
}
const FILTERS = {
  all: ['All', () => true],
  script: ['Script pending', v => !v.steps.script],
  render: ['Render pending', v => !v.steps.render],
  ready: ['Ready to post', v => PLATFORMS.some(([p]) => isReady(v, p))],
  done: ['Posted everywhere', allPosted]
};
const inFolder = () => shown().filter(v => ui.folder === 'all' || v.folder === ui.folder);
function visible() {
  const q = ui.q.trim().toLowerCase();
  const order = new Map(S.folders.map((f, i) => [f.id, i]));
  return inFolder()
    .filter(FILTERS[ui.filter][1])
    .filter(v => !ui.platform || (!v.up[ui.platform]?.done && !v.up[ui.platform]?.skip))
    .filter(v => !q || String(v.no) === q.replace(/^[#v]/, '') || `${v.title}\n${v.script}\n${v.notes}`.toLowerCase().includes(q))
    .sort((a, b) => order.get(a.folder) - order.get(b.folder) || (ui.desc ? b.no - a.no : a.no - b.no));
}

const pages = n => Math.max(1, Math.ceil(n / PER_PAGE));
/** The rows on the current page. */
function pageRows(list = visible()) {
  ui.page = Math.max(0, Math.min(ui.page, pages(list.length) - 1));
  return list.slice(ui.page * PER_PAGE, (ui.page + 1) * PER_PAGE);
}
function showPageOf(id) { ui.page = Math.max(0, Math.floor(visible().findIndex(v => v.id === id) / PER_PAGE)); }
function pager(total) {
  const n = pages(total);
  if (n < 2) return '';
  const from = ui.page * PER_PAGE;
  return `<nav class="pager" aria-label="Pages"><button data-act="page" data-id="${ui.page - 1}" data-key="pg-prev"${ui.page ? '' : ' disabled'}>Previous page</button>
    <label>Page <select id="page-pick" style="--cols:${Math.min(n, 6)}">${Array.from({ length: n }, (_, i) => `<option value="${i}"${i === ui.page ? ' selected' : ''}>${i + 1}</option>`).join('')}</select> of ${n}</label>
    <span class="sub">${from + 1} to ${Math.min(from + PER_PAGE, total)} of ${plural(total, 'video')}</span>
    <button class="primary" data-act="page" data-id="${ui.page + 1}" data-key="pg-next"${ui.page < n - 1 ? '' : ' disabled'}>Next page</button></nav>`;
}
function goPage(i) { ui.page = i; render(); $('#list').scrollIntoView({ block: 'start' }); }

/* ---------- main view ---------- */
let noTyped = false; // the person set the quick add number by hand, so leave it alone
function syncNo() {
  noTyped = false;
  $('#q-no').value = splitV($('#q-title').value)?.no || nextNo($('#q-folder').value);
}
function render() {
  const key = document.activeElement?.dataset?.key;
  if (ui.folder !== 'all' && !shownFolders().some(f => f.id === ui.folder)) ui.folder = 'all';
  const scope = inFolder();

  $('#folders').innerHTML = [{ id: 'all', name: 'All videos' }, ...shownFolders()].map(f =>
    `<button data-act="folder" data-id="${esc(f.id)}" data-key="f-${esc(f.id)}" aria-current="${ui.folder === f.id}">${f.id === 'all' ? ICONS.all : ICONS.folder}<span>${esc(f.name)}</span><span class="n">${f.id === 'all' ? shown().length : shown().filter(v => v.folder === f.id).length}</span></button>`
  ).join('') + '<button class="new" data-act="new-folder">' + ICONS.add + '<span>New folder</span></button>';

  $('#heading').innerHTML = ui.folder === 'all' ? '<h2>All videos</h2>'
    : `<h2>${esc(folderName(ui.folder))}</h2><button class="quiet" data-act="rename-folder">Rename</button>`
      + (!scope.length && S.folders.length > 1 ? '<button class="quiet danger" data-act="delete-folder">Delete folder</button>' : '');

  const bars = meters($('#platforms'));
  $('#platforms').innerHTML = PLATFORMS.map(([p, name]) => {
    const total = scope.filter(v => !v.up[p]?.skip).length, done = scope.filter(v => v.up[p]?.done && !v.up[p]?.skip).length;
    const ready = scope.filter(v => isReady(v, p)).length;
    return `<button data-act="platform" data-id="${p}" data-key="p-${p}" aria-pressed="${ui.platform === p}" title="Show only videos not yet on ${name}">
      <span class="name">${mark(p)}${name}</span><span class="count">${done} <small>of ${total} uploaded</small></span>
      <span class="meter"><i style="width:${total ? done / total * 100 : 0}%"></i></span>
      <span class="todo">${ready ? `${ready} ready to post` : 'Nothing waiting'}</span></button>`;
  }).join('');
  slideMeters($('#platforms'), bars);

  $('#filters').innerHTML = Object.entries(FILTERS).map(([k, [name, fn]]) =>
    `<button data-act="filter" data-id="${k}" data-key="fl-${k}" aria-pressed="${ui.filter === k}">${name}<span class="n">${scope.filter(fn).length}</span></button>`).join('')
    + (ui.platform ? `<button data-act="platform" data-id="${ui.platform}" aria-pressed="true">Not on ${PLATFORMS.find(x => x[0] === ui.platform)[1]} ✕</button>` : '');
  $('#sort').textContent = ui.desc ? 'Newest first' : 'Oldest first';
  $('#sort').title = 'Change the order';

  const sel = $('#q-folder'), prev = sel.value;
  sel.innerHTML = options(ui.folder !== 'all' ? ui.folder : shownFolders().some(f => f.id === prev) ? prev : shownFolders()[0].id);
  syncNo();

  renderList();
  renderDisk();
  renderDailyButton();
  renderRail();
  if ($('#daily').open) drawDaily();
  if (key) document.querySelector(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
}
const options = cur => S.folders.filter(f => f.id === cur || shownFolders().includes(f)).map(f => `<option value="${esc(f.id)}"${f.id === cur ? ' selected' : ''}>${esc(f.name)}</option>`).join('');

function renderList() {
  const list = visible(), rowsNow = pageRows(list);
  if (!list.length) {
    $('#list').innerHTML = shown().length
      ? '<div class="empty"><h3>No videos match</h3><p>Nothing here fits the current folder, filter and search.</p><button data-act="clear">Clear filters</button></div>'
      : `<div class="empty"><h3>Your register is empty</h3><p>Create your first video with the New video button. If your rendered videos are named v1, v2, v3 and so on, connect their folder and they will be added for you.</p>${canDisk ? '<button data-act="connect">Connect video folder</button>' : ''}</div>`;
    $('#list').innerHTML += otherNote();
    return;
  }
  const cols = S.steps.length + PLATFORMS.length + 3;
  let lastFolder = null, rows = '';
  for (const v of rowsNow) {
    if (ui.folder === 'all' && S.folders.length > 1 && v.folder !== lastFolder) {
      lastFolder = v.folder;
      rows += `<tr class="group"><th colspan="${cols}">${esc(folderName(v.folder))}<span class="n">${list.filter(x => x.folder === v.folder).length}</span></th></tr>`;
    }
    const src = v.of && vid(v.of), rec = S.videos.filter(x => x.of === v.id).length;
    const sub = [src && `Recreation of v${src.no}, ${src.title}`, rec && plural(rec, 'recreation'), v.script && plural(words(v.script), 'word')].filter(Boolean).join(' · ');
    const name = `v${v.no} ${v.title}`;
    rows += `<tr class="${isComplete(v) ? 'complete' : 'pending'}"><td class="no">v${v.no}</td><td class="t"><button class="open" data-act="open" data-id="${v.id}" data-key="o-${v.id}">${esc(v.title || 'Untitled')}</button>${sub ? `<div class="sub">${esc(sub)}</div>` : ''}</td>`
      + S.steps.map(s => `<td class="c" data-label="${esc(s.name)}"><input type="checkbox" class="tick" data-tick="${v.id}" data-col="${s.id}" data-key="t-${v.id}-${s.id}" aria-label="${esc(s.name + ', ' + name)}"${v.steps[s.id] ? ` checked title="${esc(v.steps[s.id])}"` : ''}></td>`).join('')
      + PLATFORMS.map(([p, pn], i) => {
        const u = v.up[p] || {};
        return `<td class="c${i ? '' : ' first-up'}" data-label="${pn}">` + (u.skip
          ? `<button class="skip" data-act="unskip" data-id="${p}:${v.id}" title="Not planned for ${pn}. Click to plan it.">skip</button>`
          : `<input type="checkbox" class="tick${isReady(v, p) ? ' ready' : ''}" data-tick="${v.id}" data-col="${p}" data-key="t-${v.id}-${p}" aria-label="${esc(`${pn}, ${name}`)}"${u.done ? ` checked title="Uploaded ${esc(u.date || '')}"` : ''}>`) + '</td>';
      }).join('')
      + `<td class="c all" data-label="All"><input type="checkbox" class="tick" data-tick="${v.id}" data-col="all" data-key="t-${v.id}-all" aria-label="${esc('All platforms, ' + name)}" title="All platforms"${allPosted(v) ? ' checked' : ''}${canTick(v, 'all') ? '' : ' disabled'}></td></tr>`;
  }
  const head = (c, label, cls = '') => {
    const can = rowsNow.filter(v => canTick(v, c)), n = can.filter(v => ticked(v, c)).length;
    return `<th class="c${cls}"><label>${esc(label)}<input type="checkbox" class="tick" data-colall="${c}" data-key="h-${c}" aria-label="${esc(colName(c))}, all videos on this page" title="Tick all ${can.length} on this page"${can.length && n === can.length ? ' checked' : ''}${can.length ? '' : ' disabled'}></label></th>`;
  };
  $('#list').innerHTML = `<table><thead><tr><th class="no">No.</th><th class="t">Video</th>${S.steps.map(s => head(s.id, s.name)).join('')}${PLATFORMS.map(([p, n], i) => head(p, n, i ? '' : ' first-up')).join('')}${head('all', 'All', ' all')}</tr></thead><tbody>${rows}</tbody></table>${pager(list.length)}
    <p class="hint"><span><i class="complete"></i>Everything done</span><span><i class="pending"></i>Still pending</span><span><i></i>Rendered, waiting to be uploaded</span><span>Boxes in the heading tick every video on this page.</span><span>Hold Shift and click a second box to tick everything between.</span></p>` + otherNote();
}

function otherNote() {
  const n = S.videos.filter(isOther).length;
  return n ? `<p class="hint"><span>${plural(n, 'video')} without a v number ${S.showOther ? 'shown' : 'hidden'}.</span><button class="quiet" data-act="toggle-other">${S.showOther ? 'Hide' : 'Show'}</button><button class="quiet danger" data-act="remove-other">Remove from register</button></p>` : '';
}
function setTick(v, col, on) {
  if (col === 'all') return PLATFORMS.forEach(([p]) => setTick(v, p, on));
  if (PLATFORMS.some(([p]) => p === col)) {
    const u = up(v, col);
    if (u.skip || !!u.done === on) return;
    u.done = on; u.date = on ? today() : '';
  } else if (on) v.steps[col] ||= today();
  else delete v.steps[col];
}
const isPlatform = c => PLATFORMS.some(([p]) => p === c);
const ticked = (v, c) => !!(c === 'all' ? allPosted(v) : isPlatform(c) ? v.up[c]?.done : v.steps[c]);
const canTick = (v, c) => c === 'all' ? PLATFORMS.some(([p]) => !v.up[p]?.skip) : !isPlatform(c) || !v.up[c]?.skip;
/** Column heading box: tick or untick every video on the current page. */
async function tickColumn(col) {
  const list = pageRows().filter(v => canTick(v, col)), on = !list.every(v => ticked(v, col));
  const ids = list.filter(v => on ? !ticked(v, col) : ticked(v, col)).map(v => v.id);
  if (!on && !await ask(`Untick ${colName(col)} for all?`, `<p>This unticks ${plural(ids.length, 'video')} and clears the dates.</p>`, 'Untick all')) return render();
  mutate(() => ids.forEach(id => vid(id) && setTick(vid(id), col, on)), `${colName(col)} ${on ? 'ticked' : 'unticked'} for ${plural(ids.length, 'video')}.`);
}
const colName = c => c === 'all' ? 'All platforms' : PLATFORMS.find(p => p[0] === c)?.[1] || S.steps.find(s => s.id === c)?.name;

/* ---------- video details ---------- */
let videoUrl = null;
/** A video opened with the New video button and closed without typing anything is dropped again. */
const isBlank = v => !v.title.trim() && !v.script.trim() && !v.notes.trim() && !v.ref && !v.path && !v.of && !Object.keys(v.steps).length
  && !Object.values(v.up).some(u => u.done || u.skip || u.link) && !S.videos.some(x => x.of === v.id);
function endFresh() {
  const v = ui.fresh && vid(ui.fresh);
  ui.fresh = null;
  if (!v) return null;
  if (!isBlank(v)) return v;
  S.videos = S.videos.filter(x => x !== v); save(); return null;
}
function openVideo(id) {
  if (ui.fresh !== id) endFresh();
  ui.open = id; dropVideo(); drawDrawer();
  if (!$('#drawer').open) $('#drawer').showModal();
  $('#drawer').scrollTop = 0;
}
function dropVideo() { if (videoUrl) URL.revokeObjectURL(videoUrl); videoUrl = null; }
function drawDrawer() {
  const v = vid(ui.open), d = $('#drawer');
  if (!v) { d.close(); return; }
  const key = d.contains(document.activeElement) && document.activeElement.dataset.key, top = d.scrollTop;
  const all = () => [...d.querySelectorAll('input,select,textarea,button')], at = all().indexOf(document.activeElement), was = all().length;
  hideToast();
  const fresh = ui.fresh === v.id;
  const root = v.of && vid(v.of) ? vid(v.of) : v;
  const family = [root, ...S.videos.filter(x => x.of === root.id)].filter(x => x.id !== v.id);
  const script = `<section class="sheet"><div class="sheet-head"><h3>Script</h3><span class="sub" id="count"></span></div>
      <textarea class="script" data-f="script" placeholder="Write or paste your script here. It saves as you type." aria-label="Script">${esc(v.script)}</textarea>
      <div class="sheet-foot"><button class="read" data-act="read">Read for voice over</button><button class="quiet" data-act="copy-script">Copy script</button><button class="quiet" data-act="save-script">${disk.ok ? 'Save as .txt in folder' : 'Download as .txt'}</button></div>
    </section>`;
  const fileAndRecreations = `<section><h3>Video file</h3>
      <input data-f="path" value="${esc(v.path)}" placeholder="For example: p1/v12.mp4" aria-label="Video file location">
      <div id="player">${v.path && disk.ok ? '<button data-act="play">Play video</button>' : `<p class="path">${disk.ok ? 'Scan your folder to fill this in, or type the location.' : 'Connect your video folder to play the file here.'}</p>`}</div>
    </section>
    <section class="rel"><div class="line spread"><h3>${v === root ? 'Recreations' : 'Original and other recreations'}</h3><button data-act="recreate">Make a recreation</button></div>
      <div>${family.map(x => `<button data-act="open" data-id="${x.id}">v${x.no} ${esc(x.title)} <span class="sub">${esc(folderName(x.folder))}${x === root ? ', original' : ''}</span></button>`).join('') || '<p class="path">None yet. A recreation gets its own folder, number, script and upload ticks.</p>'}</div>
    </section>`;
  d.innerHTML = `<div class="d-head"><h2><span class="badge">v${v.no}</span>${fresh ? 'New video' : 'Video'}</h2><button data-act="close"${fresh ? ' class="primary">Save and close' : '>Close'}</button></div><div class="d-body">
    <section class="intro">
      <input class="title" data-f="title" value="${esc(v.title)}" placeholder="What is this video about?" aria-label="Title">
      <div class="meta"><label class="field"><span>No.</span><input type="number" min="1" data-f="no" value="${v.no}"></label>
      <label class="field"><span>Folder</span><select data-f="folder">${options(v.folder)}</select></label>
      <div class="field"><span id="ref-l">Reference video link</span><div class="ref"><input type="url" data-f="ref" value="${esc(v.ref)}" placeholder="Paste a video link" aria-labelledby="ref-l">${/^https?:\/\//i.test(v.ref || '') ? `<a href="${esc(v.ref)}" target="_blank" rel="noopener">Open</a>` : ''}</div></div></div>
      <div class="line pills">${S.steps.map(s => `<label class="chk"><input type="checkbox" class="tick" data-dtick="${s.id}" data-key="d-${s.id}"${v.steps[s.id] ? ' checked' : ''}>${esc(s.name)}</label>`).join('')}</div>
    </section>
    ${script}
    ${fresh ? '' : fileAndRecreations}
    <section><h3>Notes</h3><textarea data-f="notes" aria-label="Notes" placeholder="Shots, music, hashtags or anything to remember">${esc(v.notes)}</textarea></section>
    <div><button class="quiet danger" data-act="delete-video">${fresh ? 'Discard this video' : 'Delete from register'}</button></div></div>`;
  countWords(v);
  d.scrollTop = top;
  if (key) d.querySelector(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
  else if (at >= 0) all()[at + Math.min(0, all().length - was)]?.focus({ preventScroll: true });
}
let pointer = false, pending = null;
/** Redraw after a text box changes, but only once the click or Tab that left it has finished. */
function softDraw(after) {
  pending = () => { pending = null; if (ui.open) drawDrawer(); after?.(); };
  if (!pointer) setTimeout(() => { if (!pointer) pending?.(); });
}
document.addEventListener('pointerdown', () => { pointer = true; }, true);
for (const t of ['pointerup', 'pointercancel', 'keydown']) document.addEventListener(t, () => { pointer = false; if (pending) setTimeout(() => pending?.(), 30); }, true);
function countWords(v) {
  const n = words(v.script), sec = Math.round(n / 2.5);
  $('#count').textContent = n ? `${plural(n, 'word')}, about ${sec < 60 ? sec + ' sec' : Math.floor(sec / 60) + ' min ' + sec % 60 + ' sec'} spoken` : '';
}
$('#drawer').addEventListener('close', () => {
  if ($('#drawer').open) return; // already reopened for another video
  dropVideo(); ui.open = null; hideToastIfHosted(); $('#drawer').innerHTML = '';
  const v = endFresh(); if (v) showPageOf(v.id); render();
  if (v) toast(`v${v.no} ${v.title || 'Untitled'} saved in ${folderName(v.folder)}.`);
});
$('#modal').addEventListener('close', () => hideToastIfHosted());
function hideToastIfHosted() { if (toastEl.parentNode !== document.body) hideToast(); }

$('#drawer').addEventListener('input', e => {
  const v = vid(ui.open), { f } = e.target.dataset;
  if (!v) return;
  if (['title', 'script', 'notes', 'path', 'ref'].includes(f)) { v[f] = e.target.value; if (f === 'path') v.keep = true; }
  else return;
  undoCopy = null; save();
  if (f === 'script') countWords(v);
});
$('#drawer').addEventListener('change', e => {
  const v = vid(ui.open), el = e.target, { f, dtick } = el.dataset;
  if (!v) return;
  if (dtick) { const on = el.checked; mutate(() => setTick(v, dtick, on)); drawDrawer(); if (on) flash(`#drawer [data-key="d-${dtick}"]`, 'just'); }
  else if (f === 'no') {
    const n = parseInt(el.value, 10);
    if (!(n > 0)) { el.value = v.no; return; }
    if (taken(v.folder, n, v.id)) { el.value = v.no; toast(`Number ${n} is already used in ${folderName(v.folder)}.`); return; }
    ui.noSet = v.id;
    mutate(() => { v.no = n; }); softDraw();
  } else if (f === 'title' && ui.fresh === v.id && ui.noSet !== v.id && splitV(v.title)) {
    const { no, rest } = splitV(v.title);
    if (taken(v.folder, no, v.id)) { if (!rest) mutate(() => { v.title = ''; }); softDraw(() => existsToast(v.folder, no)); return; }
    ui.noSet = v.id;
    mutate(() => { v.no = no; v.title = rest || `v${no}`; }); softDraw();
  } else if (f === 'folder') {
    const fresh = ui.fresh === v.id, no = fresh && ui.noSet !== v.id || taken(el.value, v.no, v.id) ? nextNo(el.value) : v.no, old = v.no;
    mutate(() => { v.folder = el.value; v.no = no; }); drawDrawer();
    if (no !== old && (!fresh || ui.noSet === v.id)) toast(`Number ${old} was taken in that folder, so this is now ${no}.`);
  } else if (f === 'path' || f === 'ref') softDraw();
});

/* ---------- reading view for voice over ---------- */
/** One sentence per line. The saved script itself is not changed. */
function sentences(text) {
  const out = [];
  for (const para of text.split(/\n+/)) {
    let cur = '';
    for (const w of para.trim().split(/\s+/)) {
      if (!w) continue;
      cur += (cur ? ' ' : '') + w;
      if (/[.!?…।॥]+["'”’)\]]*$/.test(w) && !/^["'“(]*(mr|mrs|ms|dr|prof|st|sr|jr|vs|no|rs|etc|[a-z]|\d+)\.$/i.test(w)) { out.push(cur); cur = ''; }
    }
    if (cur) out.push(cur);
  }
  return out;
}
let readAt = 0, readSize = Math.min(56, Math.max(20, +localStorage.getItem(KEY + '-size') || 30));
function openReader() {
  const v = vid(ui.open), lines = sentences(v.script);
  if (!lines.length) return toast('Write the script first.');
  $('#reader').innerHTML = `<div class="r-head"><h2>v${v.no} ${esc(v.title)}</h2><div class="line"><span class="sub" id="r-pos"></span><button data-act="size" data-id="-4" aria-label="Smaller text">A−</button><button data-act="size" data-id="4" aria-label="Larger text">A+</button><button class="primary" data-act="close-reader">Close</button></div></div>
    <div class="r-body" tabindex="0" aria-label="Script, one sentence per line">${lines.map((l, i) => `<p data-line="${i}">${esc(l)}</p>`).join('')}</div>
    <p class="r-hint">Press Space or the down arrow for the next line, the up arrow to go back, or click any line.</p>`;
  $('#reader').showModal();
  $('#reader').style.setProperty('--size', readSize + 'px');
  readLine(0); $('.r-body').focus();
}
function readLine(i) {
  const all = [...document.querySelectorAll('.r-body p')];
  if (!all.length) return;
  readAt = Math.max(0, Math.min(all.length - 1, i));
  all.forEach((p, n) => { p.classList.toggle('now', n === readAt); p.classList.toggle('past', n < readAt); });
  all[readAt].scrollIntoView({ block: 'center' });
  $('#r-pos').textContent = `Line ${readAt + 1} of ${all.length}`;
}
$('#reader').addEventListener('click', e => { const p = e.target.closest('[data-line]'); if (p) readLine(+p.dataset.line); });
$('#reader').addEventListener('keydown', e => {
  if (e.target.closest('button') && (e.key === ' ' || e.key === 'Enter')) return;
  const step = { ' ': 1, ArrowDown: 1, Enter: 1, PageDown: 1, ArrowUp: -1, PageUp: -1 }[e.key];
  if (step) { e.preventDefault(); readLine(readAt + step); }
});

/* ---------- daily tasks ---------- */
const START_TASKS = [['make', 'Make videos', 5], ['topics', 'Find topics', 5], ['write', 'Write scripts', 5], ['voice', 'Record voice overs', 5], ['reply', 'Reply to comments', 1]]
  .map(([id, name, target]) => ({ id, name, target }));
const tasks = () => S.tasks || START_TASKS;
const ownTasks = () => S.tasks ||= structuredClone(START_TASKS);
const count = (day, t) => Math.min(t.target, S.days?.[day]?.c?.[t.id] || 0);
const dayScore = day => { const l = tasks(); return { done: l.filter(t => count(day, t) >= t.target).length, total: l.length }; };
const dayText = (day, o) => new Date(day + 'T12:00').toLocaleDateString('en-IN', o);
const daysBack = n => { const d = new Date(today() + 'T12:00'); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };
let taskDay = null, taskEdit = false; // taskDay null means today
function setCount(day, t, n) {
  const d = (S.days ||= {})[day] ||= { c: {} };
  d.c[t.id] = Math.max(0, Math.min(t.target, n));
  keepScore(day);
}
/** Remember each day's result, so editing the list later does not rewrite past days. */
function keepScore(day) { if (S.days?.[day]) Object.assign(S.days[day], dayScore(day)); }
function renderDailyButton() {
  const s = dayScore(today());
  $('#daily-btn').innerHTML = `Daily tasks <span class="n">${s.done}/${s.total}</span>`;
  $('#daily-btn').classList.toggle('all-done', s.total > 0 && s.done === s.total);
}
/** Side panel on wide screens: videos created in the last 7 days. */
function renderRail() {
  const days = [6, 5, 4, 3, 2, 1, 0].map(n => { const day = daysBack(n); return { day, n: shown().filter(v => v.created === day && !isBlank(v)).length }; });
  const most = Math.max(1, ...days.map(d => d.n)), sum = days.reduce((t, d) => t + d.n, 0);
  $('#rail').innerHTML = `<section class="card"><h3>Created in the last 7 days</h3><p class="score">${sum} <small>${sum === 1 ? 'video' : 'videos'}</small></p>
      <div class="wk" role="list">${days.map(d => `<div role="listitem" tabindex="0"${d.day === today() ? ' data-today' : ''} aria-label="${esc(dayText(d.day, { weekday: 'long', day: 'numeric', month: 'long' }))}: ${plural(d.n, 'video')}"><span class="col"><b>${d.n}</b><i style="height:${d.n / most * 100}%"></i></span><span class="sub">${dayText(d.day, { weekday: 'short' })}</span></div>`).join('')}</div></section>`;
}
function drawDaily() {
  const d = $('#daily'), day = taskDay || today(), now = dayScore(day), key = d.contains(document.activeElement) && document.activeElement.dataset.key, top = d.scrollTop;
  const bars = meters(d);
  hideToastIfHosted();
  const isToday = day === today();
  d.innerHTML = `<div class="d-head"><h2>Daily tasks</h2><button data-act="close-daily">Close</button></div><div class="d-body">
    <section><div class="line spread"><h3>${isToday ? 'Today, ' : ''}${esc(dayText(day, { weekday: 'long', day: 'numeric', month: 'long' }))}</h3>${isToday ? '' : '<button data-act="task-day" data-id="">Back to today</button>'}</div>
      <p class="score">${now.total && now.done === now.total ? 'All tasks finished' : `${now.done} of ${plural(now.total, 'task')} finished`}</p>
      <span class="meter"><i style="width:${now.total ? now.done / now.total * 100 : 0}%"></i></span></section>
    <section class="tasks">${taskEdit ? tasks().map(t => `<div class="task edit"><input data-task="${esc(t.id)}" data-p="name" maxlength="60" value="${esc(t.name)}" aria-label="Task name"><input type="number" min="1" max="20" data-task="${esc(t.id)}" data-p="target" value="${t.target}" aria-label="How many a day, ${esc(t.name)}"><button class="quiet danger" data-act="del-task" data-id="${esc(t.id)}">Remove</button></div>`).join('')
      + '<form id="add-task" class="task edit" autocomplete="off"><input name="name" maxlength="60" required placeholder="New task" aria-label="New task"><input name="target" type="number" min="1" max="20" value="1" required aria-label="How many a day"><button>Add</button></form><p class="sub">The number is how many times a day you do it.</p>'
      : tasks().map(t => { const n = count(day, t); return `<div class="task${n >= t.target ? ' done' : ''}"><div class="line spread"><b>${esc(t.name)}</b><span class="sub">${n} of ${t.target}</span></div>
        <div class="boxes">${Array.from({ length: t.target }, (_, i) => `<input type="checkbox" class="tick" data-unit="${i + 1}" data-task="${esc(t.id)}" data-key="u-${esc(t.id)}-${i}" aria-label="${esc(t.name)}, ${i + 1} of ${t.target}"${i < n ? ' checked' : ''}>`).join('')}</div></div>`; }).join('') || '<p class="sub">No tasks yet. Choose Edit tasks to add one.</p>'}
      <div><button data-act="task-edit" data-key="task-edit"${taskEdit ? ' class="primary"' : ''}>${taskEdit ? 'Done editing' : 'Edit tasks'}</button></div></section>
    <section><h3>Last 7 days</h3><div class="week">${[6, 5, 4, 3, 2, 1, 0].map(n => {
      const x = daysBack(n), r = n ? S.days?.[x] : dayScore(x);
      return `<button data-act="task-day" data-id="${n ? x : ''}" data-key="day-${n}" aria-pressed="${x === day}" class="${r?.total && r.done === r.total ? 'full' : ''}"><span>${dayText(x, { weekday: 'short' })}</span><b>${r?.total ? `${r.done}/${r.total}` : '–'}</b></button>`;
    }).join('')}</div><p class="sub">Click a day to see it or to tick something you forgot.</p></section></div>`;
  slideMeters(d, bars);
  d.scrollTop = top;
  if (key) d.querySelector(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
}
$('#daily').addEventListener('close', () => { hideToastIfHosted(); renderDailyButton(); });
$('#daily').addEventListener('click', e => {
  if (e.target === $('#daily') && e.clientX < $('#daily').getBoundingClientRect().left) return $('#daily').close();
  const { unit, task } = e.target.dataset;
  if (!unit) return;
  const t = tasks().find(x => x.id === task), day = taskDay || today(), n = +unit;
  mutate(() => setCount(day, t, count(day, t) >= n ? n - 1 : n)); // a ticked box unticks itself and those after it
});
$('#daily').addEventListener('input', e => {
  const { task, p } = e.target.dataset;
  if (!task || !p) return;
  const val = p === 'name' ? e.target.value.trim() : Math.round(+e.target.value);
  if (p === 'name' ? !val : !(val >= 1 && val <= 20)) return; // keep the last good value while typing
  ownTasks().find(x => x.id === task)[p] = val;
  keepScore(today()); undoCopy = null; save(); renderDailyButton();
});
$('#daily').addEventListener('submit', e => {
  e.preventDefault();
  const f = new FormData(e.target), name = f.get('name').trim();
  if (!name) return;
  mutate(() => { ownTasks().push({ id: uid(), name, target: +f.get('target') }); keepScore(today()); });
  $('#add-task [name=name]').focus();
});
// A page left open overnight moves on to the new day
let lastDay = today();
setInterval(() => { if (lastDay !== today()) { lastDay = today(); renderDailyButton(); renderRail(); if ($('#daily').open && !taskEdit) drawDaily(); } }, 30000);

/* ---------- small dialogs ---------- */
function modal(html) {
  hideToastIfHosted();
  const m = $('#modal'); m.innerHTML = html;
  if (!m.open) m.showModal();
  return m;
}
/** Form dialog; resolves to an object of field values, or null when cancelled. */
function ask(title, body, ok) {
  return new Promise(res => {
    const m = modal(`<form><h2>${esc(title)}</h2>${body}<div class="end"><button type="button" data-act="close-modal">Cancel</button><button class="primary">${esc(ok)}</button></div></form>`);
    let out = null;
    m.querySelector('form').onsubmit = e => { e.preventDefault(); out = Object.fromEntries(new FormData(e.target)); m.close(); };
    // 'close' fires late, so one from a dialog that was just replaced can land here: ignore it.
    m.addEventListener('close', function done() {
      if (m.open) return;
      m.removeEventListener('close', done); res(out);
    });
  });
}
const textField = (label, val = '') => `<label class="field"><span>${label}</span><input name="name" required maxlength="80" value="${esc(val)}" autofocus></label>`;
async function askName(title, label, val, ok, exists) {
  const r = await ask(title, textField(label, val), ok), n = r?.name.trim();
  if (!n) return null;
  if (n.toLowerCase() !== (val || '').toLowerCase() && exists.some(x => x.name.toLowerCase() === n.toLowerCase())) { toast(`"${n}" already exists.`); return null; }
  return n;
}

function settings() {
  modal(`<div class="m"><h2>Columns and backup</h2>
    <p>Add a column for any other step you tick off, such as Voice over or Thumbnail.</p>
    <ul>${S.steps.map(s => `<li>${esc(s.name)}${FIXED_STEPS.includes(s.id) ? '<span class="sub">Always shown</span>' : `<button class="quiet danger" data-act="del-step" data-id="${s.id}">Remove</button>`}</li>`).join('')}</ul>
    <div><button data-act="add-step">Add column</button></div>
    <h2>Backup</h2><p>${disk.ok ? `Saved automatically to ${disk.file} in ${esc(disk.handle.name)}.` : auth.uid ? 'Your list is saved to your account. You can also download a copy.' : 'Your register is stored in this browser. Clearing browser data erases it, so connect a folder or download a backup.'}</p>
    <div class="line"><button data-act="export">Download backup</button><button data-act="import">Restore backup</button>${auth.uid && localStorage.getItem(KEY) ? '<button data-act="export-old">Download the list from before login</button>' : ''}</div>
    <div class="end"><button class="primary" data-act="close-modal">Done</button></div></div>`);
}
function download(name, text, type) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/* ---------- video folder on disk (Chrome and Edge) ---------- */
const canDisk = 'showDirectoryPicker' in window;
const disk = { file: DATA_FILE, handle: null, ok: false, saved: false };
let diskTimer, writing = Promise.resolve();

function idb(mode, fn) {
  return new Promise((res, rej) => {
    const o = indexedDB.open(KEY, 1);
    o.onupgradeneeded = () => o.result.createObjectStore('h');
    o.onerror = () => rej(o.error);
    o.onsuccess = () => {
      const r = fn(o.result.transaction('h', mode).objectStore('h'));
      r.onsuccess = () => { res(r.result); o.result.close(); }; r.onerror = () => rej(r.error);
    };
  });
}
function renderDisk() {
  $('#disk').innerHTML = !canDisk ? 'Open this page in Chrome or Edge to link your video folder.'
    : disk.ok ? `<span>Folder: <b>${esc(disk.handle.name)}</b>${disk.saved ? '<br>Register saved there' : ''}</span><button data-act="scan">Scan for videos</button><button class="quiet" data-act="connect">Change folder</button>`
    : disk.handle ? `<span>Folder: <b>${esc(disk.handle.name)}</b></span><button data-act="reconnect">Reconnect folder</button>`
    : '<button data-act="connect">Connect video folder</button>';
}
function scheduleDisk() { if (disk.ok) { clearTimeout(diskTimer); diskTimer = setTimeout(writeDisk, 1200); } }
async function writeText(dir, name, text) {
  const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
  await w.write(text); await w.close();
}
function writeDisk() {
  clearTimeout(diskTimer);
  writing = writing.then(async () => {
    if (!disk.ok) return;
    try { await writeText(disk.handle, disk.file, JSON.stringify(S, null, 1)); disk.saved = true; }
    catch { disk.ok = disk.saved = false; toast('Could not save to your video folder. Reconnect it; your data is still safe in this browser.'); }
    renderDisk();
  });
  return writing;
}
async function readText(fileHandle) {
  const buf = await (await fileHandle.getFile()).arrayBuffer(), b = new Uint8Array(buf);
  return new TextDecoder(b[0] === 0xFF && b[1] === 0xFE ? 'utf-16le' : b[0] === 0xFE && b[1] === 0xFF ? 'utf-16be' : 'utf-8').decode(buf);
}
/** Use a folder. Checks any register already saved there before the first write. */
async function attach(handle) {
  disk.ok = false; disk.saved = false;
  let raw = null, found = null;
  const read = async name => {
    try { return await readText(await handle.getFileHandle(name)); }
    catch (e) { if (e.name !== 'NotFoundError') throw e; return null; }
  };
  disk.file = DATA_FILE; raw = await read(DATA_FILE);
  let owner; try { owner = JSON.parse(raw)?.owner; } catch {}
  if (auth.uid && owner && owner !== auth.uid) { // another account's list is in this folder: leave it alone
    disk.file = `mr-informative-tracker-${auth.uid.slice(0, 8)}.json`; raw = await read(disk.file);
  }
  if (raw !== null) { try { const d = JSON.parse(raw); if (valid(d)) found = d; } catch {} }
  let use = false;
  if (found && found.updatedAt !== S.updatedAt) {
    if (!S.videos.length) use = found.videos.length > 0;
    else if (found.updatedAt > S.updatedAt) {
      use = !!await ask('A newer register is in this folder', `<p>The folder has ${plural(found.videos.length, 'video')}, saved ${new Date(found.updatedAt).toLocaleString()}. This browser has ${plural(S.videos.length, 'video')}.</p><p>Cancel keeps the one in this browser. The other is kept as a separate file either way.</p>`, 'Use the folder register');
    }
  }
  if (use && S.videos.length) await writeText(handle, `mr-informative-tracker-browser-${Date.now()}.json`, JSON.stringify(S));
  else if (!use && raw !== null && (!found || found.updatedAt > S.updatedAt)) await writeText(handle, `mr-informative-tracker-old-${Date.now()}.json`, raw);
  if (use) { S = found; if (auth.uid) S.owner = auth.uid; localStorage.setItem(storeKey, JSON.stringify(S)); undoCopy = null; cloud.later(); }
  disk.handle = handle; disk.ok = true;
  await idb('readwrite', s => s.put(handle, rootKey()));
  await writeDisk(); render();
  if (use) toast('Register loaded from your folder.');
}
async function connect() {
  let h;
  try { h = await window.showDirectoryPicker({ id: 'videos', mode: 'readwrite' }); }
  catch (e) { if (e.name !== 'AbortError') toast('Chrome did not allow that folder. Choose a different one.'); return; }
  await attach(h); await scan();
}
async function reconnect() {
  if (await disk.handle.requestPermission({ mode: 'readwrite' }) === 'granted') await attach(disk.handle);
}

const serial = name => { const m = name.match(/^\s*(?:[a-z]+[\s_-]*)?#?0*(\d{1,5})(?![\da-z])/i); return m && +m[1] > 0 ? +m[1] : null; };
const cleanTitle = name => name.replace(/\.[^.]+$/, '').replace(/^\s*(?:(?:video|v|ep|episode|part|no)[\s_-]*)?#?\d+\s*[-_.):]*\s*/i, '').replace(/_/g, ' ').trim();

async function walk(dir, path, folder, dirNo, depth, out) {
  for await (const [name, h] of dir.entries()) {
    if (/^\.|^\$|^node_modules$|^Adobe /i.test(name)) continue;
    if (h.kind === 'directory') {
      if (depth >= 4) continue;
      const n = vNumber(name);
      try { await walk(h, path + name + '/', n ? folder : name, n ? { n, name } : null, depth + 1, out); }
      catch { out.unreadable++; }
      continue;
    }
    const video = VIDEO_EXT.test(name), txt = /\.txt$/i.test(name);
    if (!video && !txt) continue;
    const no = dirNo?.n || (video ? vNumber(name) : serial(name));
    if (!no) { if (video) out.unnumbered++; continue; }
    const title = (dirNo && cleanTitle(dirNo.name + '.x')) || cleanTitle(name);
    (video ? out.videos : out.scripts).push({ no, folder, title, path: path + name, h });
  }
}
async function scan() {
  if (!disk.ok) return;
  toast('Scanning your folder…');
  const out = { videos: [], scripts: [], unnumbered: 0, unreadable: 0 };
  try { await walk(disk.handle, '', disk.handle.name, null, 0, out); }
  catch { toast('Could not read the folder. Reconnect it and try again.'); return; }
  hideToast();
  const key = (f, n) => f.toLowerCase() + '|' + n;
  const known = new Map(shown().map(v => [key(folderName(v.folder), v.no), v]));
  const paths = new Set(S.videos.map(v => v.path).filter(Boolean));
  const fresh = new Map(), match = [];
  let extra = 0;
  for (const f of out.videos) {
    if (paths.has(f.path)) continue;
    const k = key(f.folder, f.no), v = known.get(k);
    if (v) { if (!v.path && !match.some(m => m.v === v)) match.push({ v, f }); else extra++; }
    else if (fresh.has(k)) extra++; else fresh.set(k, f);
  }
  const groups = new Map();
  for (const f of fresh.values()) groups.set(f.folder, [...(groups.get(f.folder) || []), f]);
  const notes = [
    match.length && `${plural(match.length, 'video')} already in the register will be linked to the file and ticked as rendered.`,
    out.unnumbered && `${plural(out.unnumbered, 'video')} skipped: the name does not start with v and a number.`,
    extra && `${plural(extra, 'extra file')} skipped: same folder and number as another video.`,
    out.unreadable && `${plural(out.unreadable, 'folder')} could not be read.`
  ].filter(Boolean).map(t => `<p>${t}</p>`).join('');
  if (!groups.size && !match.length && !out.scripts.length) {
    modal(`<div class="m"><h2>No new videos found</h2>${notes || '<p>Every v-numbered video in this folder is already in the register.</p>'}<div class="end"><button class="primary" data-act="close-modal">Close</button></div></div>`);
    return;
  }
  const names = [...groups.keys()];
  const r = await ask('Add what was found', `${names.length ? `<p>Choose which folders to add. New videos are ticked as rendered.</p><ul>${names.map((n, i) => `<li><label class="chk"><input type="checkbox" class="tick" name="g${i}" checked>${esc(n)}</label><span class="sub">${plural(groups.get(n).length, 'video')}</span></li>`).join('')}</ul>` : ''}${notes}${out.scripts.length ? `<p>${plural(out.scripts.length, 'numbered .txt file')} found. Each fills in the script of the video with the same number, only if that script is empty.</p>` : ''}<p>Your files are not moved or changed.</p>`, 'Add to register');
  if (!r) return;

  const texts = [];
  const chosen = names.filter((_, i) => r['g' + i]);
  for (const s of out.scripts) { try { texts.push({ ...s, text: await readText(s.h) }); } catch {} }
  let added = 0, scripts = 0;
  const before = JSON.stringify(S);
  for (const { v, f } of match) { v.path = f.path; v.steps.render ||= today(); }
  for (const n of chosen) {
    let fo = S.folders.find(x => x.name.toLowerCase() === n.toLowerCase());
    if (!fo) S.folders.push(fo = { id: uid(), name: n });
    for (const f of groups.get(n)) { newVideo({ no: f.no, folder: fo.id, title: f.title || `Video ${f.no}`, path: f.path, steps: { render: today() } }); added++; }
  }
  for (const s of texts) {
    if (!s.text.trim()) continue;
    const same = shown().filter(v => v.no === s.no);
    const v = same.find(x => folderName(x.folder).toLowerCase() === s.folder.toLowerCase()) || (same.length === 1 ? same[0] : null);
    if (v && !v.script.trim()) { v.script = s.text; v.steps.script ||= today(); scripts++; }
  }
  if (added && S.folders.length > 1 && !S.videos.some(v => v.folder === 'main')) S.folders = S.folders.filter(f => f.id !== 'main');
  save(); undoCopy = before; render();
  toast(`${plural(added, 'video')} added, ${plural(match.length, 'file')} linked, ${plural(scripts, 'script')} filled in.`, true);
}
async function dirAt(parts, create) {
  let d = disk.handle;
  for (const p of parts) d = await d.getDirectoryHandle(p, { create });
  return d;
}
const safe = s => s.replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90).replace(/[. ]+$/, '') || 'Untitled';
async function saveScript(v) {
  if (!v.script.trim()) return toast('The script is empty.');
  const name = `v${v.no} - ${safe(v.title)}.txt`;
  if (!disk.ok) return download(name, v.script, 'text/plain');
  const fn = folderName(v.folder);
  const parts = v.path ? v.path.split('/').slice(0, -1) : fn.toLowerCase() === disk.handle.name.toLowerCase() ? [] : [safe(fn)];
  try {
    const d = await dirAt(parts, true);
    let old = null;
    try { old = await readText(await d.getFileHandle(name)); } catch (e) { if (e.name !== 'NotFoundError') throw e; }
    if (old !== null && old !== v.script && !await ask('Replace the script file?', `<p>${esc([...parts, name].join('/'))} already exists with different text.</p>`, 'Replace file')) return;
    await writeText(d, name, v.script);
    toast(`Saved to ${[disk.handle.name, ...parts, name].join('/')}`);
  } catch { toast('Could not save the script file. Reconnect the folder and try again.'); }
}
async function play(v) {
  try {
    const parts = v.path.split(/[\\/]/).filter(Boolean), file = parts.pop();
    const f = await (await (await dirAt(parts, false)).getFileHandle(file)).getFile();
    if (ui.open !== v.id) return;
    dropVideo(); videoUrl = URL.createObjectURL(f);
    $('#player').innerHTML = `<video controls autoplay src="${videoUrl}"></video>`;
    $('#player video').onerror = () => { $('#player').innerHTML = '<p class="path">The browser cannot play this format. Open it in your video player instead.</p>'; };
  } catch { toast(`File not found: ${v.path}`); }
}

/* ---------- actions ---------- */
const actions = {
  page: i => goPage(+i),
  folder: id => { ui.folder = id; ui.page = 0; render(); },
  filter: id => { ui.filter = id; ui.page = 0; render(); },
  platform: id => { ui.platform = ui.platform === id ? null : id; ui.page = 0; render(); },
  sort: () => { ui.desc = !ui.desc; ui.page = 0; render(); },
  clear: () => { Object.assign(ui, { page: 0, filter: 'all', platform: null, q: '' }); $('#search').value = ''; render(); },
  daily: () => { taskDay = null; taskEdit = false; drawDaily(); $('#daily').showModal(); $('#daily').scrollTop = 0; },
  'close-daily': () => $('#daily').close(),
  'task-day': id => { taskDay = id || null; drawDaily(); },
  'task-edit': () => { taskEdit = !taskEdit; drawDaily(); },
  'del-task': id => {
    const t = tasks().find(x => x.id === id);
    mutate(() => { S.tasks = ownTasks().filter(x => x.id !== id); keepScore(today()); }, `Removed ${t.name}.`);
  },
  open: openVideo,
  'new-video': () => {
    endFresh();
    const folder = $('#q-folder').value;
    Object.assign(ui, { filter: 'all', platform: null, q: '' }); $('#search').value = '';
    mutate(() => { ui.fresh = newVideo({ no: nextNo(folder), folder }).id; });
    openVideo(ui.fresh);
    $('#drawer [data-f=title]').focus();
  },
  close: () => $('#drawer').close(),
  'close-modal': () => $('#modal').close(),
  undo: () => {
    if (!undoCopy) return hideToast();
    S = JSON.parse(undoCopy); undoCopy = null; hideToast(); save(); render(); if (ui.open) drawDrawer();
  },
  'new-folder': async () => {
    const n = await askName('New folder', 'Folder name', '', 'Create folder', S.folders);
    if (n) mutate(() => { const f = { id: uid(), name: n }; S.folders.push(f); ui.folder = f.id; ui.page = 0; });
  },
  'rename-folder': async () => {
    const f = S.folders.find(x => x.id === ui.folder), n = await askName('Rename folder', 'Folder name', f.name, 'Rename', S.folders);
    if (n) mutate(() => { S.folders.find(x => x.id === f.id).name = n; });
  },
  'delete-folder': () => {
    const f = S.folders.find(x => x.id === ui.folder);
    mutate(() => { S.folders = S.folders.filter(x => x !== f); }, `Deleted folder ${f.name}.`);
  },
  unskip: at => {
    const i = at.indexOf(':'), p = at.slice(0, i), v = vid(at.slice(i + 1));
    mutate(() => { up(v, p).skip = false; }, `v${v.no}: ${colName(p)} planned again.`);
  },
  'copy-script': async () => {
    try { await navigator.clipboard.writeText(vid(ui.open).script); toast('Script copied.'); } catch { toast('The browser blocked copying. Select the text and press Ctrl+C.'); }
  },
  'save-script': () => saveScript(vid(ui.open)),
  read: openReader,
  'close-reader': () => $('#reader').close(),
  size: d => {
    readSize = Math.min(56, Math.max(20, readSize + +d));
    localStorage.setItem(KEY + '-size', readSize);
    $('#reader').style.setProperty('--size', readSize + 'px'); readLine(readAt);
  },
  play: () => play(vid(ui.open)),
  'toggle-other': () => mutate(() => { S.showOther = !S.showOther; }),
  'remove-other': async () => {
    const l = S.videos.filter(isOther), used = l.filter(v => v.script.trim() || v.notes.trim() || PLATFORMS.some(([p]) => v.up[p]?.done)).length;
    if (!await ask(`Remove ${plural(l.length, 'video')}?`, `<p>These have no v number in the file name.${used ? ` ${used} of them ${used === 1 ? 'has' : 'have'} a script, notes or upload ticks, which will be removed too.` : ''} Your video files are not touched.</p>`, 'Remove')) return;
    mutate(() => {
      const gone = new Set(l.map(v => v.id)), from = new Set(l.map(v => v.folder));
      S.videos = S.videos.filter(v => !gone.has(v.id));
      S.videos.forEach(v => { if (gone.has(v.of)) v.of = null; });
      const keep = S.folders.filter(f => !from.has(f.id) || S.videos.some(v => v.folder === f.id));
      S.folders = keep.length ? keep : [{ id: 'main', name: 'Main videos' }];
      S.showOther = false;
    }, `Removed ${plural(l.length, 'video')} from the register.`);
  },
  recreate: async () => {
    const v = vid(ui.open), root = v.of && vid(v.of) ? v.of : v.id, other = S.folders.find(f => f.id !== vid(root).folder);
    const r = await ask('Make a recreation', `${textField('Title', v.title)}<label class="field"><span>Folder</span><select name="folder">${options(other?.id)}<option value="+"${other ? '' : ' selected'}>New folder: Recreations</option></select></label><label class="chk"><input type="checkbox" class="tick" name="copy" checked>Start with a copy of the script</label>`, 'Create recreation');
    if (!r) return;
    let id;
    mutate(() => {
      let folder = r.folder;
      if (folder === '+') {
        let f = S.folders.find(x => x.name.toLowerCase() === 'recreations');
        if (!f) S.folders.push(f = { id: uid(), name: 'Recreations' });
        folder = f.id;
      }
      id = newVideo({ title: r.name.trim() || v.title, folder, no: nextNo(folder), of: root, script: r.copy ? v.script : '' }).id;
    });
    openVideo(id);
  },
  'delete-video': () => {
    const v = vid(ui.open);
    $('#drawer').close();
    mutate(() => { S.videos = S.videos.filter(x => x.id !== v.id); S.videos.forEach(x => { if (x.of === v.id) x.of = null; }); }, `Deleted v${v.no} from the register. The video file is untouched.`);
  },
  settings,
  theme: t => {
    if (t === themeNow()) return;
    localStorage.setItem(KEY + '-theme', t);
    if (document.startViewTransition && !calm.matches) document.startViewTransition(() => setTheme(t)); else setTheme(t);
  },
  'add-step': async () => {
    $('#modal').close();
    const n = await askName('Add column', 'Column name', '', 'Add column', S.steps);
    if (n) mutate(() => S.steps.push({ id: 's' + uid(), name: n }));
    settings();
  },
  'del-step': id => {
    const s = S.steps.find(x => x.id === id);
    $('#modal').close();
    mutate(() => { S.steps = S.steps.filter(x => x.id !== id); S.videos.forEach(v => delete v.steps[id]); }, `Removed column ${s.name}.`);
  },
  export: () => download(`mr-informative-backup-${today()}.json`, JSON.stringify(S, null, 1), 'application/json'),
  'export-old': () => download('mr-informative-before-login.json', localStorage.getItem(KEY), 'application/json'),
  import: () => {
    const i = document.createElement('input'); i.type = 'file'; i.accept = '.json';
    i.onchange = async () => {
      let d; try { d = JSON.parse(await i.files[0].text()); } catch {}
      if (!valid(d)) return toast('That file is not a register backup.');
      $('#modal').close();
      mutate(() => { S = d; }, `Restored ${plural(d.videos.length, 'video')}.`);
    };
    i.click();
  },
  sync: () => cloud.sync(),
  'sign-out': async () => {
    auth.wait('Logging out…');
    await writeDisk();
    await Promise.race([cloud.sync(), new Promise(r => setTimeout(r, 3000))]); // anything unsent stays in this browser
    await auth.signOut();
  },
  connect, reconnect, scan
};
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (b) Promise.resolve(actions[b.dataset.act](b.dataset.id)).catch(err => { console.error(err); toast('That did not work: ' + err.message); });
  else if (e.target === $('#drawer') && e.clientX < $('#drawer').getBoundingClientRect().left) $('#drawer').close();
});
$('#list').addEventListener('click', e => {
  const { tick, col, colall } = e.target.dataset;
  if (colall) return void tickColumn(colall);
  if (!tick) return;
  const on = e.target.checked, ids = pageRows().map(v => v.id), a = ids.indexOf(ui.last?.id), b = ids.indexOf(tick);
  const range = e.shiftKey && ui.last?.col === col && a >= 0 ? ids.slice(Math.min(a, b), Math.max(a, b) + 1) : [tick];
  ui.last = { id: tick, col };
  const v = vid(tick), open = new Set(range.filter(id => !isComplete(vid(id))));
  mutate(() => range.forEach(id => setTick(vid(id), col, on)),
    range.length > 1 ? `${colName(col)} ${on ? 'ticked' : 'unticked'} for ${range.length} videos.` : `v${v.no}: ${colName(col)} ${on ? 'ticked' : 'unticked'}.`);
  if (on) for (const id of range) {
    flash(`[data-key="t-${id}-${col}"]`, 'just');
    if (open.has(id) && isComplete(vid(id))) flash(`tr:has([data-tick="${id}"])`, 'won');
  }
});
$('#search').addEventListener('input', e => { ui.q = e.target.value; ui.page = 0; renderList(); });
$('#list').addEventListener('change', e => { if (e.target.id === 'page-pick') goPage(+e.target.value); });
$('#q-folder').addEventListener('change', syncNo);
$('#q-title').addEventListener('input', () => { if (!noTyped) syncNo(); });
$('#q-no').addEventListener('input', () => { noTyped = true; });
$('#quick').addEventListener('submit', e => {
  e.preventDefault();
  const folder = $('#q-folder').value;
  let title = $('#q-title').value.trim();
  if (!title) return;
  const t = splitV(title), no = t && !noTyped ? t.no : parseInt($('#q-no').value, 10);
  if (taken(folder, no)) return existsToast(folder, no);
  if (t?.no === no) title = t.rest || `v${no}`;
  Object.assign(ui, { filter: 'all', platform: null, q: '' }); $('#search').value = '';
  $('#q-title').value = '';
  mutate(() => showPageOf(newVideo({ no, folder, title }).id));
  $('#q-title').focus();
});
// Keep two open tabs in step
window.addEventListener('storage', e => {
  if (e.key === KEY + '-theme') return setTheme(e.newValue);
  if (e.key !== storeKey) return;
  S = load(); undoCopy = null; render(); if (ui.open) drawDrawer();
});

function renderAccount() {
  $('#account').innerHTML = auth.on
    ? `<span class="who">Logged in as <b>${esc(auth.email)}</b></span><span role="status"${cloud.problem ? ' class="warn"' : ''}>${esc(cloud.status)}</span>${cloud.problem ? '<button class="quiet" data-act="sync">Try again</button>' : ''}<button class="primary log-out" data-act="sign-out">Log out</button>`
    : '<span>Login is off. Add your project url in <b>supabase-config.js</b>.</span>';
}
// Nothing is shown or read from disk until the person is signed in
auth.ready(async () => {
  if (auth.uid) await cloud.open(); else S = load();
  if (S.videos.some(isBlank)) { S.videos = S.videos.filter(v => !isBlank(v)); save(); }
  const app = $('.app'); app.classList.add('enter'); setTimeout(() => app.classList.remove('enter'), 1000);
  render(); renderAccount();
  // The account's list comes first, then the copy in the video folder
  if (auth.uid) await Promise.race([cloud.sync(), new Promise(r => setTimeout(r, 10000))]);
  if (!canDisk) return;
  const h = await idb('readonly', s => s.get(rootKey())).catch(console.error);
  if (!h) return;
  disk.handle = h;
  if (await h.queryPermission({ mode: 'readwrite' }) === 'granted') await attach(h).catch(console.error); else renderDisk();
});
