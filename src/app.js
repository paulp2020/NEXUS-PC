const $ = id => document.getElementById(id);

// ---- Themes (the colours themselves live in style.css) ----
const THEMES = [
  ['nexus', 'NEXUS', 'linear-gradient(135deg,#040916,#0a3345 60%,#3fd8ff)'],
  ['playstation', 'PlayStation style', 'linear-gradient(135deg,#0a2a78,#06308f 60%,#ffffff)'],
  ['xbox', 'Xbox style', 'linear-gradient(135deg,#0b0f0b,#12300f 60%,#9bf00b)'],
  ['synthwave', 'Synthwave', 'linear-gradient(135deg,#1b0536,#4a0a66 55%,#ff3ec9)'],
  ['ember', 'Ember', 'linear-gradient(135deg,#120c08,#3a1708 55%,#ff8a1f)'],
  ['aurora', 'Aurora', 'linear-gradient(135deg,#05161b,#0d4a45 55%,#5cffc4)'],
  ['oled', 'OLED Black', 'linear-gradient(135deg,#000,#1a1a1a 60%,#ffffff)']
];
const getTheme = () => { try { const t = localStorage.getItem('nexus-theme'); return THEMES.some(x => x[0] === t) ? t : 'nexus'; } catch { return 'nexus'; } };
const applyTheme = id => { document.documentElement.dataset.theme = id; };
applyTheme(getTheme());

// Selection highlight that doesn't rely on :focus. Windows sometimes keeps keyboard focus on the game even though
// the launcher is on screen; the page still gets controller input but would draw no focus ring.
let cur = null;
const _focus = HTMLElement.prototype.focus;
HTMLElement.prototype.focus = function (o) {
  _focus.call(this, o);
  if (cur && cur !== this) cur.classList.remove('cur');
  cur = this; this.classList.add('cur');
  if (!document.hasFocus() && this.onfocus) this.onfocus(); // the real focus event won't fire in an unfocused window
  this.scrollIntoView && this.scrollIntoView({ block: 'nearest', inline: 'nearest' });
};
const hue = s => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);
const grad = g => `linear-gradient(155deg,hsl(${hue(g.name)} 65% 40%),hsl(${hue(g.name)} 55% 13%))`;
let games = [], filter = 'All', flip = false;
const launchers = () => ['All', ...new Set(games.map(g => g.launcher))];

function show(g) {
  $('hChip').textContent = g.launcher; $('hTitle').textContent = g.name; $('hMeta').textContent = 'Installed';
  const a = flip ? $('bgA') : $('bgB'), b = flip ? $('bgB') : $('bgA'); flip = !flip;
  a.style.background = (g.art ? `url("${g.art.hero}"),` : '') +
    `radial-gradient(circle at 70% 40%,var(--blue),transparent 60%),linear-gradient(120deg,var(--bg2),var(--bg1))`;
  a.style.backgroundSize = 'cover'; a.style.backgroundPosition = 'center';
  a.classList.add('on'); b.classList.remove('on');
}

// Shows a "Launching" screen until the game/Steam takes focus, and ignores extra clicks meanwhile.
let busy = false, pausedName = null, modalEl = null;
async function launch(g) {
  if (busy || modalEl) return false;
  if (pausedName === g.name) { api.resume(); return true; }
  if (pausedName) {
    const old = pausedName;
    if (!(await confirmBox('Close ' + old + ' and play ' + g.name + '? Unsaved progress in ' + old + ' will be lost.', 'Close & play'))) return false;
    await api.quit();
  }
  busy = true;
  const o = document.createElement('div');
  o.style.cssText = 'position:fixed;inset:0;z-index:40;display:grid;place-content:center;text-align:center;background:var(--overlay);font-size:30px;font-weight:600';
  o.textContent = 'Launching ' + g.name + '\u2026';
  document.body.append(o);
  const done = () => { clearTimeout(t); o.remove(); busy = false; };
  const t = setTimeout(done, 20000);
  addEventListener('blur', () => addEventListener('focus', done, { once: true }), { once: true });
  api.launch(g.id);
  return true;
}

function card(g, cls) {
  const b = document.createElement('button'), img = g.art && (cls === 'wide' ? g.art.wide : g.art.poster);
  b.className = `card ${cls}${img ? '' : ' noart'}`; b.dataset.i = g.name[0]; b.dataset.id = g.id;
  b.style.backgroundImage = (img ? `url("${img}"),` : '') + grad(g); b.style.backgroundSize = 'cover';
  const n = document.createElement('span'); n.className = 'name'; n.textContent = g.name; b.append(n);
  b.onfocus = () => show(g); b.onclick = () => openDetail(g);
  return b;
}

function extraTile(label, fn) {
  const b = document.createElement('button'); b.className = 'tile'; b.textContent = label; b.onclick = fn; return b;
}
function render() {
  $('r0').replaceChildren(...launchers().map(l => {
    const b = document.createElement('button');
    b.className = 'tile' + (l === filter ? ' sel' : ''); b.textContent = l; b.onclick = () => setFilter(l);
    return b;
  }), extraTile('Rescan', () => load()), extraTile('Themes', openThemes));
  const recent = games.filter(g => g.lastPlayed > 0).sort((a, b) => b.lastPlayed - a.lastPlayed).slice(0, 8);
  $('r1').replaceChildren(...recent.map(g => card(g, 'wide')));
  $('h1').hidden = $('r1').hidden = !recent.length;
  $('r2').replaceChildren(...games.filter(g => filter === 'All' || g.launcher === filter).map(g => card(g, 'post')));
}
function setFilter(l) { filter = l; render(); $('r0').children[launchers().indexOf(l)].focus(); }
function cycle(d) { const ls = launchers(); setFilter(ls[(ls.indexOf(filter) + d + ls.length) % ls.length]); }

async function load() {
  games = await api.scan(); if (!launchers().includes(filter)) filter = 'All'; render();
  await fit(); await new Promise(r => setTimeout(r, 200)); await fit(); // second pass settles text wrapping
  document.body.classList.add('ready');
  if (!games.length) { $('hTitle').textContent = 'No games found'; $('hMeta').textContent = 'Install a game, or use Settings \u2192 Add a game, then press Rescan.'; return; }
  const first = (!$('r1').hidden && $('r1').firstChild) || $('r2').firstChild;
  first && first.focus({ preventScroll: true });
}

function move(dx, dy) {
  if (modalEl) { // arrows only switch between the dialog's buttons (the theme picker is a grid, so up/down jump a row)
    const bs = [...modalEl.querySelectorAll('button')], n = bs[bs.indexOf(document.activeElement) + (dx || dy * (modalEl.cols || 0))];
    n && n.focus(); return;
  }
  if (detailEl) { // game page: left/right between its buttons
    const bs = [...detailEl.querySelectorAll('.btn')].filter(b => !b.hidden), n = bs[bs.indexOf(document.activeElement) + dx];
    n && n.focus(); return;
  }
  const rows = [$('topr'), pbtns, $('r0'), $('r1'), $('r2')].filter(r => r.offsetParent && r.children.length), cur = document.activeElement;
  const r = rows.findIndex(x => x.contains(cur));
  if (r < 0) { rows[rows.length - 1].firstChild.focus(); return; }
  const it = [...rows[r].children], i = it.indexOf(cur);
  if (dx) { const n = it[i + dx]; n && n.focus(); }
  else { const o = rows[r + dy]; o && o.children[Math.min(i, o.children.length - 1)].focus(); }
}
addEventListener('keydown', e => {
  const m = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (m) { e.preventDefault(); move(...m); }
});

// Controller: d-pad or left stick moves, A launches, B jumps back to the games, LB/RB switch launcher.
// Polling only runs while this window has focus, so a running game never receives these inputs.
let lastFrame = performance.now(); // proves the page is still being drawn
(function tickFrame() { lastFrame = performance.now(); requestAnimationFrame(tickFrame); })();
let lastDirect = 0; // last time the page read the controller itself (only works while Windows gives it focus)
function goBack() {
  if (modalEl) return modalEl.cancel();
  if (detailEl) return closeDetail();
  const f = $('r1').hidden ? $('r2') : $('r1'); f.firstChild && f.firstChild.focus();
}
const act = {
  l: () => move(-1, 0), r: () => move(1, 0), u: () => move(0, -1), d: () => move(0, 1),
  a: () => document.activeElement && document.activeElement.click(),
  b: () => goBack(),
  lb: () => cycle(-1), rb: () => cycle(1)
};
// Main path: buttons read by the app itself (XInput) and relayed here. Unlike the page's own gamepad reading,
// this keeps working while a paused game still holds the controller.
let useDirect = false; // the page's own gamepad reading is only used if the background reader isn't running
api.onPadFallback(() => { useDirect = true; });
api.onPad(name => { act[name] && act[name](); });
const held = {};
const press = (k, on, fn) => { if (on && !held[k]) fn(); held[k] = on; };
setInterval(() => {
  if (!useDirect || !document.hasFocus()) return;
  const p = [...navigator.getGamepads()].find(Boolean); if (!p) return;
  lastDirect = Date.now();
  const bt = i => p.buttons[i] && p.buttons[i].pressed, ax = p.axes;
  press('l', bt(14) || ax[0] < -.6, () => move(-1, 0)); press('r', bt(15) || ax[0] > .6, () => move(1, 0));
  press('u', bt(12) || ax[1] < -.6, () => move(0, -1)); press('d', bt(13) || ax[1] > .6, () => move(0, 1));
  press('a', bt(0), () => document.activeElement.click());
  press('b', bt(1), () => goBack());
  press('lb', bt(4), () => cycle(-1)); press('rb', bt(5), () => cycle(1));
}, 60);

// Small yes/no dialog. Cancel is focused by default; B cancels.
function confirmBox(text, yesLabel) {
  return new Promise(res => {
    const prev = document.activeElement;
    modalEl = document.createElement('div');
    modalEl.className = 'modal';
    const msg = document.createElement('div'); msg.style.maxWidth = '30em'; msg.textContent = text;
    const row = document.createElement('div'); row.style.cssText = 'display:flex;gap:16px';
    const mk = (label, v) => { const b = document.createElement('button'); b.className = 'tile'; b.textContent = label; b.style.cssText = 'flex:none;width:auto;height:auto;padding:12px 30px;border-radius:999px;font-size:20px'; b.onclick = () => close(v); return b; };
    const close = v => { modalEl.remove(); modalEl = null; prev && prev.focus && prev.focus(); res(v); };
    const no = mk('Cancel', false); modalEl.cancel = () => close(false);
    row.append(mk(yesLabel, true), no); modalEl.append(msg, row); document.body.append(modalEl); no.focus();
  });
}

// ---- Game page: big banner, description, Play, and a way to set your own image ----
let detailEl = null, detailPrev = null, detailId = null, detailDirty = false;
const decode = t => new DOMParser().parseFromString(t || '', 'text/html').documentElement.textContent;
const mkEl = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
function openDetail(g) {
  if (modalEl || busy || detailEl) return;
  detailPrev = document.activeElement; detailId = g.id; detailDirty = false;
  const d = detailEl = mkEl('div'); d.id = 'detail';
  const full = mkEl('div', 'dfull'), hero = mkEl('div', 'dhero'), body = mkEl('div', 'dbody'), poster = mkEl('div', 'dposter');
  const text = mkEl('div', 'dtext'), chips = mkEl('div', 'dchips'), syn = mkEl('p', 'dsyn'), btns = mkEl('div', 'dbtns');
  poster.dataset.i = g.name[0];
  chips.append(mkEl('span', '', g.launcher));
  const btn = (label, primary, fn) => { const b = mkEl('button', 'btn' + (primary ? ' primary' : ''), label); b.onclick = fn; return b; };
  const paint = () => {
    const a = g.art, layer = img => (img ? `url("${img}"),` : '') + grad(g), big = a && (a.hero || a.wide);
    full.style.backgroundImage = hero.style.backgroundImage = layer(big);
    poster.className = 'dposter' + (a && a.poster ? '' : ' noart'); poster.style.backgroundImage = layer(a && a.poster);
    reset.hidden = !g.customArt;
  };
  const label = pausedName === g.name ? 'Resume' : pausedName ? 'Close ' + pausedName + ' & play' : 'Play';
  const play = btn('▶  ' + label, true, async () => { if (await launch(g)) closeDetail(true); });
  const change = btn('Change image', false, async () => {
    const r = await api.artPick(g.id);
    if (r) { if (!g.customArt) g.origArt = g.art; g.art = { poster: r, wide: r, hero: r }; g.customArt = true; detailDirty = true; paint(); }
    change.focus();
  });
  const reset = btn('Reset image', false, async () => {
    await api.artClear(g.id); g.art = g.origArt; g.customArt = false; detailDirty = true; paint(); change.focus();
  });
  let achData = null;
  const ach = btn('Achievements', false, () => openAchievements(g, achData)); ach.hidden = true;
  const hide = btn('Hide game', false, async () => { await api.hideGame(g.id); closeDetail(true); await load(); toast(g.name + ' is hidden. Bring it back from Settings.'); });
  const back = btn('Back', false, () => closeDetail());
  btns.append(play, change, reset, ach, hide, back);
  text.append(chips, mkEl('h1', '', g.name), syn, btns, mkEl('div', 'dhint', 'A SELECT   ·   B BACK'));
  body.append(poster, text); d.append(full, hero, body); document.body.append(d);
  paint(); play.focus();
  if (g.id.startsWith('steam:') || g.steamApp) {
    syn.textContent = 'Loading description…';
    api.details(g.id).then(info => {
      if (detailEl !== d) return;
      if (!info) { syn.textContent = 'No description available right now (you may be offline).'; return; }
      syn.textContent = decode(info.desc);
      [info.year, info.dev, ...(info.genres || [])].filter(Boolean).forEach(x => chips.append(mkEl('span', '', x)));
    }).catch(() => { if (detailEl === d) syn.textContent = ''; });
  }
  if (g.id.startsWith('steam:')) {
    api.achievements(g.id).then(r => {
      if (detailEl !== d || !r) return;
      if (r.list) { achData = r; ach.textContent = 'Achievements  ' + r.unlocked + '/' + r.total; ach.hidden = false; chips.append(mkEl('span', '', '\u2605 ' + r.unlocked + ' / ' + r.total)); }
      else if (r.error === 'private') chips.append(mkEl('span', '', 'Achievements hidden: set Game details to Public in Steam privacy'));
    }).catch(() => {});
  }
  if (g.id.startsWith('steam:') || g.steamApp) { /* description handled above */ }
  else syn.textContent = 'No description for this game yet \u2014 you can still set your own banner with Change image.';
}
function closeDetail(quiet) {
  if (!detailEl) return;
  detailEl.remove(); detailEl = null;
  const rowId = detailPrev && detailPrev.parentElement && detailPrev.parentElement.id;
  if (detailDirty) { detailDirty = false; render(); }
  if (quiet) return;
  const sel = '[data-id="' + CSS.escape(detailId) + '"]';
  const t = (rowId && $(rowId) && $(rowId).querySelector(sel)) || document.querySelector(sel) || (detailPrev && detailPrev.isConnected ? detailPrev : null);
  t && t.focus();
}

// ---- Achievements list (Steam): unlocked first, newest at the top ----
function openAchievements(g, data) {
  if (modalEl || !data) return;
  const prev = document.activeElement;
  modalEl = mkEl('div', 'modal ach'); modalEl.cols = 1;
  modalEl.cancel = () => { modalEl.remove(); modalEl = null; prev && prev.isConnected && prev.focus(); };
  const prog = mkEl('div', 'prog'), bar = mkEl('i'); bar.style.width = (data.total ? Math.round(100 * data.unlocked / data.total) : 0) + '%'; prog.append(bar);
  const list = mkEl('div', 'alist');
  const rows = [...data.list].sort((a, b) => (b.unlocked - a.unlocked) || (b.time - a.time));
  rows.forEach(a => {
    const r = mkEl('button', 'arow' + (a.unlocked ? '' : ' locked')), img = mkEl('img'), t = mkEl('div', 'atext');
    img.src = a.icon || ''; img.alt = '';
    t.append(mkEl('b', '', decode(a.name)), mkEl('span', '', decode(a.desc) || (a.unlocked ? '' : 'Hidden achievement')));
    r.append(img, t, mkEl('em', '', a.unlocked && a.time ? new Date(a.time * 1000).toLocaleDateString() : ''));
    r.onclick = () => {}; list.append(r);
  });
  modalEl.append(mkEl('div', '', g.name + ' \u2014 ' + data.unlocked + ' of ' + data.total + ' achievements'), prog, list, mkEl('div', 'mhint', 'UP / DOWN SCROLL   \u00B7   B CLOSE' + (data.source ? '   \u00B7   SOURCE: ' + data.source.toUpperCase() : '') + (data.account ? '   \u00B7   STEAM ID ' + data.account : '')));
  document.body.append(modalEl); list.firstChild && list.firstChild.focus();
}

// Short message at the bottom of the screen
function toast(text) {
  const t = mkEl('div', 'toast', text); document.body.append(t); setTimeout(() => t.remove(), 4200);
}

// Add games by hand (these open a normal Windows file window, so they're a mouse-and-keyboard job)
async function addGameFlow() {
  const r = await api.addGame(); if (!r) return;
  if (r.error) return toast(r.error);
  await load(); toast('Added ' + r.name + '. Open its page to set an image.');
}
async function addFolderFlow() {
  const r = await api.addFolder(); if (!r) return;
  if (r.error) return toast(r.error);
  await load(); toast(r.count ? 'Found ' + r.count + ' game' + (r.count === 1 ? '' : 's') + ' in that folder.' : 'No games found in that folder. Pick the folder that contains one folder per game.');
}

// ---- Settings menu (top right): themes, toggles, power options, exit ----
async function openSettings() {
  if (modalEl || busy) return;
  const prev = $('gear'), st = (await api.getSettings()) || {};
  if (modalEl) return;
  modalEl = mkEl('div', 'modal'); modalEl.cols = 1;
  const menu = mkEl('div', 'menu');
  const close = () => { if (!modalEl) return; modalEl.remove(); modalEl = null; };
  modalEl.cancel = () => { close(); prev.focus(); };
  const item = (label, value, fn, cls) => {
    const b = mkEl('button', 'btn' + (cls ? ' ' + cls : '')); b.append(mkEl('span', '', label)); const v = mkEl('b', '', value || ''); b.append(v);
    b.onclick = () => fn(b, v); menu.append(b); return b;
  };
  const onoff = x => x ? 'On' : 'Off';
  // Confirm first, then act; if the player backs out, return to this menu.
  const confirmThen = async (text, yes, fn) => { close(); if (await confirmBox(text, yes)) fn(); else openSettings(); };
  item('Themes', '\u203A', () => { close(); prev.focus(); openThemes(); });
  item('Rescan games', '\u203A', () => { close(); prev.focus(); load(); });
  hr(menu);
  item('Add a game\u2026', '\u203A', () => { close(); prev.focus(); addGameFlow(); });
  item('Add a games folder\u2026', '\u203A', () => { close(); prev.focus(); addFolderFlow(); });
  if (st.hiddenCount) item('Show hidden games', String(st.hiddenCount), async () => { close(); prev.focus(); await api.unhideAll(); await load(); toast('Hidden games are back.'); });
  hr(menu);
  item('Pause game with the Xbox button', onoff(st.pauseGame), async (b, v) => { st.pauseGame = await api.setSetting('pauseGame', !st.pauseGame); v.textContent = onoff(st.pauseGame); });
  item('24-hour clock', onoff(clock24()), (b, v) => { try { localStorage.setItem('nexus-clock24', clock24() ? '0' : '1'); } catch {} tick(); v.textContent = onoff(clock24()); });
  item('Start NEXUS with Windows', st.packaged ? onoff(st.startWithWindows) : 'Installed app only', async (b, v) => {
    if (!st.packaged) return; st.startWithWindows = await api.setSetting('startWithWindows', !st.startWithWindows); v.textContent = onoff(st.startWithWindows);
  });
  hr(menu);
  item('Sleep PC', '', () => confirmThen('Put the PC to sleep?', 'Sleep', () => api.power('sleep')));
  item('Restart PC', '', () => confirmThen('Restart the PC? Anything unsaved will be lost.', 'Restart', () => api.power('restart')));
  item('Shut down PC', '', () => confirmThen('Shut down the PC? Anything unsaved will be lost.', 'Shut down', () => api.power('shutdown')));
  hr(menu);
  item('Exit NEXUS', '', () => confirmThen(pausedName ? 'Exit NEXUS? ' + pausedName + ' is paused and will carry on running.' : 'Exit NEXUS?', 'Exit', () => api.exitApp()), 'danger');
  modalEl.append(mkEl('div', '', 'Settings'), menu, mkEl('div', 'mhint', 'A SELECT   \u00B7   B CLOSE' + (st.version ? '   \u00B7   NEXUS PC v' + st.version : '')));
  document.body.append(modalEl); menu.firstChild.focus();
}
const hr = m => m.append(document.createElement('hr'));

// ---- Theme picker: arrows preview a theme, A keeps it, B cancels ----
function openThemes() {
  if (modalEl) return;
  const prev = document.activeElement, orig = getTheme();
  modalEl = mkEl('div', 'modal'); modalEl.cols = 4;
  const row = mkEl('div', 'themes');
  const close = () => { modalEl.remove(); modalEl = null; prev && prev.isConnected && prev.focus(); };
  modalEl.cancel = () => { applyTheme(orig); close(); };
  let start = null;
  THEMES.forEach(([id, name, sw]) => {
    const b = mkEl('button', 'theme'); const i = mkEl('i'); i.style.background = sw; b.append(i, name);
    b.onfocus = () => applyTheme(id);
    b.onclick = () => { try { localStorage.setItem('nexus-theme', id); } catch {} close(); };
    if (id === orig) start = b; row.append(b);
  });
  modalEl.append(mkEl('div', '', 'Choose a theme'), row, mkEl('div', 'mhint', 'ARROWS PREVIEW   ·   A KEEP   ·   B CANCEL'));
  document.body.append(modalEl); (start || row.firstChild).focus();
}

// Bar shown while a game is paused (Xbox button). The rest of the launcher stays usable.
const pb = document.createElement('div'), pbtns = document.createElement('div'), plabel = document.createElement('span');
pb.hidden = true; pb.style.cssText = 'display:flex;align-items:center;gap:18px;margin:0 32px;padding:8px 8px 8px 22px;border-radius:999px;background:#ffffff14;border:1px solid var(--accent-line);width:fit-content;max-width:calc(100% - 64px)';
plabel.style.cssText = 'font-weight:600'; pbtns.style.cssText = 'display:flex;gap:10px';
const pbtn = (label, fn) => { const b = document.createElement('button'); b.className = 'tile'; b.textContent = label; b.style.cssText = 'flex:none;width:auto;height:auto;padding:9px 24px;border-radius:999px;font-size:16px'; b.onclick = fn; return b; };
const resumeBtn = pbtn('Resume', () => api.resume());
pbtns.append(resumeBtn, pbtn('Quit game', async () => {
  if (await confirmBox('Quit ' + pausedName + '? Unsaved progress will be lost.', 'Quit game')) api.quit();
}));
pb.append(plabel, pbtns); document.querySelector('.top').after(pb);
api.onPaused(name => { closeDetail(true); pausedName = name; plabel.textContent = '\u23F8  ' + name + ' is paused'; pb.hidden = false; resumeBtn.focus(); fit(); });
api.onResumed(() => {
  setTimeout(fit, 0);
  const was = pb.contains(document.activeElement);
  pausedName = null; pb.hidden = true;
  if (was) { const f = (!$('r1').hidden && $('r1').firstChild) || $('r2').firstChild; f && f.focus(); }
});

// Fit the whole home screen to whatever screen/resolution it is on: measure the content at normal size,
// then zoom the page so everything fits the window height (no scrolling needed).
let fitting = false, fitKey = '';
// Window height comes from the main process (independent of the current zoom), so repeated calls give the same answer.
async function fit() {
  if (fitting) return; fitting = true;
  try {
    const ch = await api.viewHeight(), h = document.body.offsetHeight;
    if (ch > 0 && h > 0) api.setZoom(Math.max(0.5, Math.min(1.6, ch / h)));
    fitKey = outerWidth + 'x' + outerHeight;
  } finally { setTimeout(() => { fitting = false; }, 150); }
}
setTimeout(() => document.body.classList.add('ready'), 6000); // safety: never stay hidden
addEventListener('resize', () => { if (!fitting && outerWidth + 'x' + outerHeight !== fitKey) fit(); });
document.fonts && document.fonts.ready.then(fit);

// Fullscreen = pointer hidden; windowed (F11) = pointer shown so the window is still usable with a mouse.
// When the window regains focus, make sure something is selected so the controller works straight away.
addEventListener('focus', () => {
  if (modalEl) return;
  const c = document.activeElement;
  if (detailEl) { if (!c || c === document.body) { const f = detailEl.querySelector('.btn'); f && f.focus(); } return; }
  if (!c || c === document.body) { const f = (!pb.hidden && pb.querySelector('button')) || (!$('r1').hidden && $('r1').firstChild) || $('r2').firstChild; f && f.focus({ preventScroll: true }); }
});

const syncCursor = () => document.documentElement.classList.toggle('windowed', innerHeight < screen.height - 2);
addEventListener('resize', syncCursor); syncCursor();

const clock24 = () => { try { return localStorage.getItem('nexus-clock24') === '1'; } catch { return false; } };
const tick = () => { $('clock').textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: !clock24() }); };
tick(); setInterval(tick, 30000);
$('gear').onclick = openSettings;
load();
