const $ = id => document.getElementById(id);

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
  a.style.background = (g.art ? `url(${g.art.hero}),` : '') +
    `radial-gradient(circle at 70% 40%,hsl(${hue(g.name)} 70% 45%),transparent 60%),` + grad(g);
  a.style.backgroundSize = 'cover'; a.style.backgroundPosition = 'center';
  a.classList.add('on'); b.classList.remove('on');
}

// Shows a "Launching" screen until the game/Steam takes focus, and ignores extra clicks meanwhile.
let busy = false, pausedName = null, modalEl = null;
async function launch(g) {
  if (busy || modalEl) return;
  if (pausedName === g.name) return api.resume();
  if (pausedName) {
    const old = pausedName;
    if (!(await confirmBox('Close ' + old + ' and play ' + g.name + '? Unsaved progress in ' + old + ' will be lost.', 'Close & play'))) return;
    await api.quit();
  }
  busy = true;
  const o = document.createElement('div');
  o.style.cssText = 'position:fixed;inset:0;z-index:10;display:grid;place-content:center;text-align:center;background:#040916d9;font-size:30px;font-weight:600';
  o.textContent = 'Launching ' + g.name + '\u2026';
  document.body.append(o);
  const done = () => { clearTimeout(t); o.remove(); busy = false; };
  const t = setTimeout(done, 20000);
  addEventListener('blur', () => addEventListener('focus', done, { once: true }), { once: true });
  api.launch(g.id);
}

function card(g, cls) {
  const b = document.createElement('button'), img = g.art && (cls === 'wide' ? g.art.wide : g.art.poster);
  b.className = `card ${cls}${img ? '' : ' noart'}`; b.dataset.i = g.name[0];
  b.style.backgroundImage = (img ? `url(${img}),` : '') + grad(g); b.style.backgroundSize = 'cover';
  const n = document.createElement('span'); n.className = 'name'; n.textContent = g.name; b.append(n);
  b.onfocus = () => show(g); b.onclick = () => launch(g);
  return b;
}

function render() {
  $('r0').replaceChildren(...launchers().map(l => {
    const b = document.createElement('button');
    b.className = 'tile' + (l === filter ? ' sel' : ''); b.textContent = l; b.onclick = () => setFilter(l);
    return b;
  }));
  const recent = games.filter(g => g.lastPlayed > 0).sort((a, b) => b.lastPlayed - a.lastPlayed).slice(0, 8);
  $('r1').replaceChildren(...recent.map(g => card(g, 'wide')));
  $('h1').hidden = $('r1').hidden = !recent.length;
  $('r2').replaceChildren(...games.filter(g => filter === 'All' || g.launcher === filter).map(g => card(g, 'post')));
}
function setFilter(l) { filter = l; render(); $('r0').children[launchers().indexOf(l)].focus(); }
function cycle(d) { const ls = launchers(); setFilter(ls[(ls.indexOf(filter) + d + ls.length) % ls.length]); }

async function load() {
  games = await api.scan(); render();
  await fit(); await new Promise(r => setTimeout(r, 200)); await fit(); // second pass settles text wrapping
  document.body.classList.add('ready');
  if (!games.length) { $('hTitle').textContent = 'No games found'; $('hMeta').textContent = 'Install a game in Steam, Epic or GOG, then press Rescan.'; return; }
  const first = (!$('r1').hidden && $('r1').firstChild) || $('r2').firstChild;
  first && first.focus({ preventScroll: true });
}

function move(dx, dy) {
  if (modalEl) { // arrows only switch between the dialog's buttons
    const bs = [...modalEl.querySelectorAll('button')], n = bs[bs.indexOf(document.activeElement) + dx];
    n && n.focus(); return;
  }
  const rows = [pbtns, $('r0'), $('r1'), $('r2')].filter(r => r.offsetParent && r.children.length), cur = document.activeElement;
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
const act = {
  l: () => move(-1, 0), r: () => move(1, 0), u: () => move(0, -1), d: () => move(0, 1),
  a: () => document.activeElement && document.activeElement.click(),
  b: () => { if (modalEl) return modalEl.cancel(); const f = $('r1').hidden ? $('r2') : $('r1'); f.firstChild && f.firstChild.focus(); },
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
  press('b', bt(1), () => { if (modalEl) return modalEl.cancel(); const f = $('r1').hidden ? $('r2') : $('r1'); f.firstChild && f.firstChild.focus(); });
  press('lb', bt(4), () => cycle(-1)); press('rb', bt(5), () => cycle(1));
}, 60);

// Small yes/no dialog. Cancel is focused by default; B cancels.
function confirmBox(text, yesLabel) {
  return new Promise(res => {
    const prev = document.activeElement;
    modalEl = document.createElement('div');
    modalEl.style.cssText = 'position:fixed;inset:0;z-index:30;display:grid;place-content:center;justify-items:center;text-align:center;gap:22px;background:#040916ee;font-size:26px;font-weight:600;padding:32px';
    const msg = document.createElement('div'); msg.style.maxWidth = '30em'; msg.textContent = text;
    const row = document.createElement('div'); row.style.cssText = 'display:flex;gap:16px';
    const mk = (label, v) => { const b = document.createElement('button'); b.className = 'tile'; b.textContent = label; b.style.cssText = 'flex:none;width:auto;height:auto;padding:12px 30px;border-radius:999px;font-size:20px'; b.onclick = () => close(v); return b; };
    const close = v => { modalEl.remove(); modalEl = null; prev && prev.focus && prev.focus(); res(v); };
    const no = mk('Cancel', false); modalEl.cancel = () => close(false);
    row.append(mk(yesLabel, true), no); modalEl.append(msg, row); document.body.append(modalEl); no.focus();
  });
}

// Bar shown while a game is paused (Xbox button). The rest of the launcher stays usable.
const pb = document.createElement('div'), pbtns = document.createElement('div'), plabel = document.createElement('span');
pb.hidden = true; pb.style.cssText = 'display:flex;align-items:center;gap:18px;margin:0 32px;padding:8px 8px 8px 22px;border-radius:999px;background:#ffffff14;border:1px solid #3fd8ff66;width:fit-content;max-width:calc(100% - 64px)';
plabel.style.cssText = 'font-weight:600'; pbtns.style.cssText = 'display:flex;gap:10px';
const pbtn = (label, fn) => { const b = document.createElement('button'); b.className = 'tile'; b.textContent = label; b.style.cssText = 'flex:none;width:auto;height:auto;padding:9px 24px;border-radius:999px;font-size:16px'; b.onclick = fn; return b; };
const resumeBtn = pbtn('Resume', () => api.resume());
pbtns.append(resumeBtn, pbtn('Quit game', async () => {
  if (await confirmBox('Quit ' + pausedName + '? Unsaved progress will be lost.', 'Quit game')) api.quit();
}));
pb.append(plabel, pbtns); document.querySelector('.top').after(pb);
api.onPaused(name => { pausedName = name; plabel.textContent = '\u23F8  ' + name + ' is paused'; pb.hidden = false; resumeBtn.focus(); fit(); });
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
  if (!c || c === document.body) { const f = (!pb.hidden && pb.querySelector('button')) || (!$('r1').hidden && $('r1').firstChild) || $('r2').firstChild; f && f.focus({ preventScroll: true }); }
});

const syncCursor = () => document.documentElement.classList.toggle('windowed', innerHeight < screen.height - 2);
addEventListener('resize', syncCursor); syncCursor();

const tick = () => { $('clock').textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); };
tick(); setInterval(tick, 30000);
$('rescan').onclick = load;
load();
