const { app, BrowserWindow, ipcMain, shell, dialog, nativeImage, net } = require('electron');
const path = require('path'), fs = require('fs'), crypto = require('crypto'), { spawn, execFile, execFileSync } = require('child_process');
const { scanAll, folderGames, steamUsers, steamRoot } = require('./scanner');
const { localAchievements } = require('./achievements');

// A fullscreen game sitting over/behind the launcher makes Chromium decide the launcher is "occluded" and stop drawing it,
// so it keeps receiving input but shows a stale picture. Turn that behaviour off.
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');

// Xbox/Guide button during a game: bring the launcher forward and freeze the game; press again to resume.
// Set to false if you'd rather the game keep running (frozen online games can disconnect).
let PAUSE_GAME = true; // can be switched in Settings

ipcMain.handle('view:height', () => (win ? win.getContentSize()[1] : 0)); // window height in screen units, unaffected by page zoom

let win, cache = new Map(), active = null, launchSeq = 0; // active = { g, hwnd, paused } for the game NEXUS launched
const stateFile = () => path.join(app.getPath('userData'), 'state.json');
const load = () => { try { return JSON.parse(fs.readFileSync(stateFile(), 'utf8')); } catch { return {}; } };
const save = s => fs.writeFileSync(stateFile(), JSON.stringify(s));

const prefsFile = () => path.join(app.getPath('userData'), 'prefs.json');
const loadPrefs = () => { try { return JSON.parse(fs.readFileSync(prefsFile(), 'utf8')); } catch { return {}; } };
const savePrefs = p => { try { fs.writeFileSync(prefsFile(), JSON.stringify(p)); } catch {} };

app.whenReady().then(() => {
  PAUSE_GAME = loadPrefs().pauseGame !== false;
  win = new BrowserWindow({
    fullscreen: true, autoHideMenuBar: true, backgroundColor: '#040916', icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, backgroundThrottling: false }
  });
  win.removeMenu();
  win.setFullScreen(true); // covers the whole screen, taskbar included
  win.on('leave-full-screen', () => { if (!win.isMinimized() && !win.__windowedOnPurpose) win.setFullScreen(true); });
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  startGuideWatcher();
  win.webContents.on('before-input-event', (e, i) => {
    if (i.type === 'keyDown' && i.key === 'F11') { win.__windowedOnPurpose = win.isFullScreen(); win.setFullScreen(!win.isFullScreen()); }
  });
});
app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => { // never leave a game frozen behind us
  if (guideProc) guideProc.kill();
  if (active && active.frozen && active.g.dir) {
    try { execFileSync('powershell', ['-NoProfile', '-Command', freeze(active.g.dir, false)], { windowsHide: true, timeout: 8000 }); } catch {}
  }
});

// ---- Custom game images (set from a game's page) ----
// Saved as small JPEGs in the app's data folder and handed to the page as data URLs.
const artDir = () => { const d = path.join(app.getPath('userData'), 'art'); fs.mkdirSync(d, { recursive: true }); return d; };
const artFile = id => path.join(artDir(), id.replace(/[^a-z0-9]+/gi, '_') + '.jpg');
const artData = id => { try { return 'data:image/jpeg;base64,' + fs.readFileSync(artFile(id)).toString('base64'); } catch { return null; } };
let dialogOpen = false; // while the file picker is open the controller must not move the launcher behind it

// Non-Steam games: if Steam's store has a game with exactly the same name, borrow its artwork and description.
// Answers are remembered on disk (hits for good, misses for a week), so this only costs time the first time.
async function matchSteamArt(games) {
  const file = path.join(app.getPath('userData'), 'steam-matches.json');
  let m = {}; try { m = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
  const now = Date.now(), norm = x => x.toLowerCase().replace(/[\u2122\u00ae\u00a9]/g, '').replace(/[^a-z0-9]+/g, '');
  const todo = games.filter(g => !g.id.startsWith('steam:') && (!m[g.id] || (m[g.id].app === 0 && now - m[g.id].t > 7 * 864e5))).slice(0, 40);
  let changed = false;
  await Promise.race([sleep(6000), Promise.all(todo.map(async g => {
    try {
      const r = await net.fetch(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(g.name)}&l=english&cc=us`, { signal: AbortSignal.timeout(5000) });
      const j = await r.json(), hit = (j.items || []).find(i => i.type === 'app' && norm(i.name) === norm(g.name));
      m[g.id] = { app: hit ? hit.id : 0, t: now }; changed = true;
    } catch {}
  }))]);
  if (changed) { try { fs.writeFileSync(file, JSON.stringify(m)); } catch {} }
  for (const g of games) {
    const hit = m[g.id];
    if (g.id.startsWith('steam:') || !hit || !hit.app) continue;
    const cdn = `https://cdn.akamai.steamstatic.com/steam/apps/${hit.app}/`;
    g.steamApp = hit.app; g.art = { poster: cdn + 'library_600x900.jpg', wide: cdn + 'header.jpg', hero: cdn + 'library_hero.jpg' };
  }
}

ipcMain.handle('games:scan', async () => {
  const p = loadPrefs(), hidden = new Set(p.hidden || []);
  const games = (await scanAll({ custom: p.custom, folders: p.folders })).filter(g => !hidden.has(g.id)), st = load();
  await matchSteamArt(games);
  cache = new Map(games.map(g => [g.id, g]));
  return games.map(g => {
    const out = { ...g, lastPlayed: Math.max(g.lastPlayed || 0, st[g.id] || 0) }, c = artData(g.id);
    if (c) { out.origArt = g.art; out.art = { poster: c, wide: c, hero: c }; out.customArt = true; }
    return out;
  });
});

// ---- Adding games by hand ----
const splitArgs = t => (t ? (t.match(/"[^"]*"|\S+/g) || []).map(x => x.replace(/^"|"$/g, '')) : []);
ipcMain.handle('games:add', async () => {
  dialogOpen = true;
  try {
    const r = await dialog.showOpenDialog(win, { title: 'Choose a game (.exe) or a shortcut to it', properties: ['openFile'], filters: [{ name: 'Games and shortcuts', extensions: ['exe', 'lnk', 'bat'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    const file = r.filePaths[0];
    let exe = file, args = [], cwd = path.dirname(file);
    const name = path.basename(file, path.extname(file));
    if (/\.lnk$/i.test(file)) {
      let l; try { l = shell.readShortcutLink(file); } catch { return { error: 'That shortcut could not be read.' }; }
      if (!l.target || !fs.existsSync(l.target)) return { error: 'That shortcut does not point to a program on this PC.' };
      exe = l.target; args = splitArgs(l.args); cwd = l.cwd || path.dirname(l.target);
    }
    const id = 'custom:' + crypto.createHash('sha1').update((exe + ' ' + args.join(' ')).toLowerCase()).digest('hex').slice(0, 12);
    const p = loadPrefs();
    p.custom = [...(p.custom || []).filter(c => c.id !== id), { id, name, exe, args, cwd }];
    p.hidden = (p.hidden || []).filter(h => h !== id); // adding a game you hid earlier brings it back
    savePrefs(p);
    return { name };
  } catch { return { error: 'Could not add that game.' }; } finally { dialogOpen = false; }
});
ipcMain.handle('games:addFolder', async () => {
  dialogOpen = true;
  try {
    const r = await dialog.showOpenDialog(win, { title: 'Choose a folder that contains your games (one folder per game)', properties: ['openDirectory'] });
    if (r.canceled || !r.filePaths[0]) return null;
    const folder = r.filePaths[0], found = folderGames([folder]);
    const p = loadPrefs(); p.folders = [...new Set([...(p.folders || []), folder])];
    const ids = new Set(found.map(g => g.id)); p.hidden = (p.hidden || []).filter(h => !ids.has(h));
    savePrefs(p);
    return { folder, count: found.length };
  } catch { return { error: 'Could not read that folder.' }; } finally { dialogOpen = false; }
});
ipcMain.handle('games:hide', (e, id) => { const p = loadPrefs(); p.hidden = [...new Set([...(p.hidden || []), id])]; savePrefs(p); return true; });
ipcMain.handle('games:unhideAll', () => { const p = loadPrefs(); const n = (p.hidden || []).length; p.hidden = []; savePrefs(p); return n; });
ipcMain.handle('art:pick', async (e, id) => {
  if (!cache.has(id)) return null;
  dialogOpen = true;
  try {
    const r = await dialog.showOpenDialog(win, { title: 'Choose an image for this game', properties: ['openFile'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    let img = nativeImage.createFromPath(r.filePaths[0]);
    if (img.isEmpty()) return null;
    if (img.getSize().width > 1920) img = img.resize({ width: 1920, quality: 'good' });
    fs.writeFileSync(artFile(id), img.toJPEG(88));
    return artData(id);
  } catch { return null; } finally { dialogOpen = false; }
});
// ---- Settings menu ----
ipcMain.handle('settings:get', () => ({
  pauseGame: PAUSE_GAME, hiddenCount: (loadPrefs().hidden || []).length, version: app.getVersion(), packaged: app.isPackaged,
  startWithWindows: app.isPackaged ? app.getLoginItemSettings().openAtLogin : false
}));
ipcMain.handle('settings:set', (e, key, value) => {
  if (key === 'pauseGame') { PAUSE_GAME = !!value; savePrefs({ ...loadPrefs(), pauseGame: PAUSE_GAME }); return PAUSE_GAME; }
  if (key === 'startWithWindows') { // only meaningful for the installed app (a dev run would register the wrong program)
    if (!app.isPackaged) return false;
    app.setLoginItemSettings({ openAtLogin: !!value }); return app.getLoginItemSettings().openAtLogin;
  }
  return null;
});
ipcMain.handle('app:exit', () => { app.quit(); });
ipcMain.handle('power:action', (e, what) => {
  const cmd = { sleep: ['rundll32.exe', ['powrprof.dll,SetSuspendState', '0,1,0']], restart: ['shutdown', ['/r', '/t', '0']], shutdown: ['shutdown', ['/s', '/t', '0']] }[what];
  if (cmd) execFile(cmd[0], cmd[1], { windowsHide: true }, () => {});
});
ipcMain.handle('art:clear', (e, id) => { try { fs.unlinkSync(artFile(id)); } catch {} return true; });

// ---- Game info for the game page (Steam only, cached on disk for 30 days) ----
// ---- Steam achievements (read from your public Steam profile; no sign-in needed) ----
const unCdata = t => t.replace(/^\s*<!\[CDATA\[|\]\]>\s*$/g, '').trim();
const xmlTag = (b, t) => { const m = b.match(new RegExp('<' + t + '>([\\s\\S]*?)</' + t + '>')); return m ? unCdata(m[1]) : ''; };
ipcMain.handle('game:achievements', async (e, id) => {
  if (!/^steam:\d+$/.test(id)) return { error: 'unsupported' };
  const appId = id.slice(6), dir = path.join(app.getPath('userData'), 'achievements2'); fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, appId + '.json');
  let cached = null;
  try { cached = JSON.parse(fs.readFileSync(file, 'utf8')); if (Date.now() - cached.t < 36e5) return cached.d; } catch {}
  const users = (await steamUsers()).slice(0, 4);
  if (!users.length) return cached ? cached.d : { error: 'nouser' };
  // 1. Best source: the files the Steam client itself keeps on this PC (works offline, ignores privacy settings).
  try {
    const root = await steamRoot();
    let bestLocal = null;
    for (const u of users) {
      const r = localAchievements(root, (BigInt(u) & 0xFFFFFFFFn).toString(), appId);
      if (r && (!bestLocal || r.unlocked > bestLocal.unlocked)) bestLocal = { ...r, account: u, source: 'local' };
    }
    if (bestLocal) { try { fs.writeFileSync(file, JSON.stringify({ t: Date.now(), d: bestLocal })); } catch {} return bestLocal; }
  } catch {}
  // 2. Otherwise ask Steam's public profile page (needs Game details set to Public).
  let why = 'none', best = null, dbg = '';
  for (const u of users) { // every Steam account on this PC: use the one that actually has unlocks for this game
    try {
      const r = await net.fetch(`https://steamcommunity.com/profiles/${u}/stats/${appId}/?xml=1&l=english`, { signal: AbortSignal.timeout(10000) });
      const x = await r.text();
      dbg += `--- ${u} (HTTP ${r.status}) ---\n${x.slice(0, 2500)}\n\n`;
      const list = [...x.matchAll(/<achievement\b([^>]*)>([\s\S]*?)<\/achievement>/g)].map(m => {
        const time = Number(xmlTag(m[2], 'unlockTimestamp')) || 0;
        const unlocked = /closed\s*=\s*["']?1/i.test(m[1]) || xmlTag(m[2], 'closed') === '1' || time > 0;
        return { name: xmlTag(m[2], 'name'), desc: xmlTag(m[2], 'description'), unlocked, time,
          icon: (xmlTag(m[2], unlocked ? 'iconClosed' : 'iconOpen') || xmlTag(m[2], 'iconClosed')).replace(/^http:/, 'https:') };
      }).filter(a => a.name);
      if (!list.length) { why = /private/i.test(x) ? 'private' : 'none'; continue; }
      const out = { total: list.length, unlocked: list.filter(a => a.unlocked).length, list, account: u, source: 'web' };
      if (!best || out.unlocked > best.unlocked) best = out;
    } catch { why = 'offline'; }
  }
  try { fs.writeFileSync(path.join(app.getPath('userData'), 'achievements-debug.txt'), `app ${appId}\n` + dbg); } catch {}
  if (best) { try { fs.writeFileSync(file, JSON.stringify({ t: Date.now(), d: best })); } catch {} return best; }
  return cached ? cached.d : { error: why };
});

ipcMain.handle('game:details', async (e, id) => {
  const gm = cache.get(id), appId = /^steam:\d+$/.test(id) ? id.slice(6) : gm && gm.steamApp;
  if (!appId) return null;
  const m = [null, String(appId)];
  const dir = path.join(app.getPath('userData'), 'details'); fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, m[1] + '.json');
  let cached = null;
  try { cached = JSON.parse(fs.readFileSync(file, 'utf8')); if (Date.now() - cached.t < 30 * 864e5) return cached.d; } catch {}
  try {
    const res = await net.fetch(`https://store.steampowered.com/api/appdetails?appids=${m[1]}&l=english`, { signal: AbortSignal.timeout(8000) });
    const j = await res.json(), d = j[m[1]] && j[m[1]].success && j[m[1]].data;
    if (!d) return cached ? cached.d : null;
    const out = { desc: d.short_description || '', genres: (d.genres || []).map(x => x.description).slice(0, 4), dev: (d.developers || []).join(', '), year: (d.release_date && d.release_date.date) || '' };
    fs.writeFileSync(file, JSON.stringify({ t: Date.now(), d: out }));
    return out;
  } catch { return cached ? cached.d : null; }
});

const sleep = ms => new Promise(r => setTimeout(r, ms));
const ps = (cmd, cb) => execFile('powershell', ['-NoProfile', '-Command', cmd], { windowsHide: true }, cb || (() => {}));
const winHandle = () => { const b = win.getNativeWindowHandle(); return (b.length >= 8 ? b.readBigUInt64LE(0) : BigInt(b.readUInt32LE(0))).toString(); };
const USER32 = `Add-Type -Name W -Namespace N -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int cx, int cy, uint f); [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr h); [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p); [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint a, uint b, bool f); [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId(); [DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, UIntPtr e); [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c); [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);';`;
// Windows only lets a window take focus if the caller "just had input": tap Alt and share input with the current foreground window.
const takeFocus = hwnd => `$p=[uint32]0; $t1=[N.W]::GetWindowThreadProcessId([N.W]::GetForegroundWindow(),[ref]$p); $t2=[N.W]::GetCurrentThreadId(); [N.W]::keybd_event(0x12,0,0,[UIntPtr]::Zero); [N.W]::keybd_event(0x12,0,2,[UIntPtr]::Zero); [N.W]::AttachThreadInput($t2,$t1,$true) | Out-Null; if ([N.W]::IsIconic([IntPtr]${hwnd})) { [N.W]::ShowWindow([IntPtr]${hwnd},9) | Out-Null } else { [N.W]::ShowWindow([IntPtr]${hwnd},5) | Out-Null }; [N.W]::BringWindowToTop([IntPtr]${hwnd}) | Out-Null; [N.W]::SetForegroundWindow([IntPtr]${hwnd}) | Out-Null; [N.W]::AttachThreadInput($t2,$t1,$false) | Out-Null;`;

// Put the launcher directly behind the given window (or at the very bottom if none), without minimising it.
let focusSeq = 0, launcherFront = true; // launcherFront: NEXUS is the screen the player is looking at
function hideLauncher(after = '1', focusGame = false) {
  if (!win) return;
  focusSeq++; launcherFront = false; win.setAlwaysOnTop(false);
  let cmd = `${USER32} [N.W]::SetWindowPos([IntPtr]${winHandle()}, [IntPtr]${after}, 0, 0, 0, 0, 0x13);`;
  if (focusGame && after !== '1') cmd += ' ' + takeFocus(after);
  ps(cmd);
}
// Taking focus back from a game is unreliable on Windows, so: jump above everything briefly, grab focus,
// and retry shortly after in case a game or overlay stole it back.
const grabFocus = () => {
  if (!win) return;
  win.show(); win.focus(); win.webContents.focus();
  ps(`${USER32} ${takeFocus(winHandle())}`, () => { if (win) { win.focus(); win.webContents.focus(); } });
};
function showLauncher() {
  if (!win) return;
  const s = ++focusSeq; launcherFront = true;
  win.restore(); win.show(); win.setAlwaysOnTop(true, 'screen-saver'); win.moveTop(); win.setFullScreen(true);
  win.webContents.invalidate(); // force a fresh frame
  grabFocus();
  [250, 700].forEach(d => setTimeout(() => { if (s === focusSeq && win && !win.isFocused()) grabFocus(); }, d));
  setTimeout(() => { if (s === focusSeq && win) { win.setAlwaysOnTop(false); if (!win.isFocused()) grabFocus(); } }, 900);
}

// ---- Pause / resume (Xbox button) ----
const inDir = dir => `Get-Process | Where-Object { $_.Path -and $_.Path.StartsWith('${(dir + path.sep).replace(/'/g, "''")}', 'OrdinalIgnoreCase') }`;
const NT = `Add-Type -Name P -Namespace N -MemberDefinition '[DllImport("ntdll.dll")] public static extern int NtSuspendProcess(IntPtr h); [DllImport("ntdll.dll")] public static extern int NtResumeProcess(IntPtr h);';`;
const freeze = (dir, on) => `${NT} ${inDir(dir)} | ForEach-Object { try { [N.P]::${on ? 'NtSuspendProcess' : 'NtResumeProcess'}($_.Handle) | Out-Null } catch {} }`;

function pauseGame() {
  if (!active || active.paused) return;
  active.paused = true;
  showLauncher(); // take focus FIRST: a frozen game window tends to hang on to it
  const tok = active.freezeTok = Date.now();
  // Freeze only once NEXUS really has focus, then give the game time to notice it lost focus and open its own pause menu.
  const t0 = Date.now();
  const tryFreeze = () => {
    if (!(PAUSE_GAME && active && active.paused && active.freezeTok === tok && active.g.dir)) return;
    if (!(win && win.isFocused()) && Date.now() - t0 < 4000) return setTimeout(tryFreeze, 250);
    setTimeout(() => {
      if (PAUSE_GAME && active && active.paused && active.freezeTok === tok && active.g.dir) { active.frozen = true; ps(freeze(active.g.dir, true)); }
    }, 1800);
  };
  setTimeout(tryFreeze, 500);
  win.webContents.send('game:paused', active.g.name);
}
function resumeGame() {
  if (!active || !active.paused) return;
  const g = active;
  g.paused = false;
  launcherFront = false; // controller input belongs to the game from this moment
  g.freezeTok = 0; // cancels a freeze that hasn't happened yet
  const wasFrozen = g.frozen && PAUSE_GAME && g.g.dir;
  g.frozen = false;
  win.webContents.send('game:resumed');
  (async () => {
    // Unfreeze FIRST and wait for it: a still-frozen game window can't take focus, which is why the hand-back sometimes failed.
    if (wasFrozen) await new Promise(r => ps(freeze(g.g.dir, false), r));
    if (active !== g || g.paused) return;
    const h = g.g.dir && await gameWindow(g.g.dir); // the game's window may have changed while paused
    if (h) g.hwnd = h;
    const handBack = () => { if (active === g && !g.paused) hideLauncher(g.hwnd || '1', true); };
    handBack(); setTimeout(handBack, 400); setTimeout(handBack, 1000); // retry in case the game was still waking up
    setTimeout(() => { if (active === g && !g.paused && win && win.isFocused()) launcherFront = true; }, 1600); // game never took focus: keep the launcher usable
  })();
}
function gameEnded(g) {
  if (!active || active.g.id !== g.id) return; // already closed by us, or an older game
  active = null;
  showLauncher();
  win.webContents.send('game:resumed');
}
// Close the running/paused game's processes so it stops using CPU/RAM
// (used by "Quit game" and when a different game is picked).
async function quitGame() {
  const a = active;
  if (!a) return;
  active = null;
  const g = a.g;
  if (g.dir) await new Promise(r => ps(`${inDir(g.dir)} | Stop-Process -Force -ErrorAction SilentlyContinue`, r));
  // Windows picks a new active window the moment the game dies (it was choosing the command window), so claim it straight away
  // instead of waiting for Steam to notice, and again a moment later in case it moves.
  grabFocus(); setTimeout(grabFocus, 400); setTimeout(grabFocus, 1000);
  if (g.id.startsWith('steam:')) { for (let i = 0; i < 10 && (await steamRunning()) !== 0; i++) await sleep(1000); } // let Steam notice
  else await sleep(1000);
  if (win) { win.webContents.send('game:resumed'); grabFocus(); } // hides the paused bar and keeps Windows from handing focus to some other window
}
ipcMain.handle('game:resume', resumeGame);
ipcMain.handle('game:quit', async () => { launchSeq++; await quitGame(); showLauncher(); });

// Windows hides the Guide button from normal controller APIs, so a tiny background PowerShell script reads it
// through XInput (undocumented entry #100) and prints a line each time it is pressed.
const GUIDE_PS = String.raw`Add-Type -TypeDefinition @"
using System; using System.Runtime.InteropServices;
public static class X {
  [StructLayout(LayoutKind.Sequential)] public struct S { public uint pk; public ushort b; public byte lt, rt; public short lx, ly, rx, ry; }
  [DllImport("xinput1_4.dll", EntryPoint="#100")] public static extern int G(int i, out S s);
}
"@
$prev = @(0,0,0,0)
while ($true) {
  for ($i = 0; $i -lt 4; $i++) {
    $s = New-Object X+S
    if ([X]::G($i, [ref]$s) -eq 0) {
      $m = [int]$s.b
      if ($s.lx -lt -18000) { $m = $m -bor 0x10000 }
      if ($s.lx -gt 18000)  { $m = $m -bor 0x20000 }
      if ($s.ly -gt 18000)  { $m = $m -bor 0x40000 }
      if ($s.ly -lt -18000) { $m = $m -bor 0x80000 }
      if ($m -ne $prev[$i]) {
        $new = $m -band (-bnot $prev[$i])
        if ($new -ne 0) { [Console]::Out.WriteLine("P $new"); [Console]::Out.Flush() }
        $prev[$i] = $m
      }
    } else { $prev[$i] = 0 }
  }
  Start-Sleep -Milliseconds 40
}`;
// Newly pressed buttons arrive here straight from XInput, independent of which window has focus.
// Guide = pause/resume. Everything else is forwarded to the launcher page as a backup for when
// Windows brings the launcher to the front but refuses to give its page keyboard/gamepad focus.
const PAD_MAP = [[0x1,'u'],[0x40000,'u'],[0x2,'d'],[0x80000,'d'],[0x4,'l'],[0x10000,'l'],[0x8,'r'],[0x20000,'r'],[0x100,'lb'],[0x200,'rb'],[0x1000,'a'],[0x2000,'b']];
function onPad(mask) {
  if ((mask & 0x400) && active) (active.paused ? resumeGame : pauseGame)();
  if (!win || !launcherFront || dialogOpen || (active && !active.paused)) return;
  for (const [bit, name] of PAD_MAP) if (mask & bit) win.webContents.send('pad', name);
}
let guideProc = null;
function startGuideWatcher() {
  const file = path.join(app.getPath('userData'), 'guide.ps1');
  fs.writeFileSync(file, GUIDE_PS);
  guideProc = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', file], { windowsHide: true });
  guideProc.stdout.on('data', d => { for (const line of String(d).split(/\r?\n/)) { const x = line.match(/^P (\d+)$/); if (x) onPad(Number(x[1])); } });
  const lost = () => { try { if (win && !win.isDestroyed()) win.webContents.send('pad-fallback'); } catch {} };
  guideProc.on('error', lost); guideProc.on('exit', lost);
}

// Steam records the running game's id in the registry (0 when nothing is running).
const steamRunning = () => new Promise(res => execFile('reg',
  ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'RunningAppID'], { windowsHide: true },
  (err, out) => { const m = out && out.match(/RunningAppID\s+REG_DWORD\s+0x([0-9a-f]+)/i); res(m ? parseInt(m[1], 16) : 0); }));

// Window handle of a process from the game's install folder that has a visible window (or null).
const gameWindow = dir => new Promise(res => execFile('powershell', ['-NoProfile', '-Command',
  `$p = Get-Process | Where-Object { $_.Path -and $_.Path.StartsWith('${(dir + path.sep).replace(/'/g, "''")}', 'OrdinalIgnoreCase') -and $_.MainWindowHandle -ne 0 } | Sort-Object WorkingSet64 -Descending | Select-Object -First 1; if ($p) { $p.MainWindowHandle.ToInt64() }`],
  { windowsHide: true }, (err, out) => { const n = !err && parseInt(out); res(n > 0 ? String(n) : null); }));

// Wait for the game to start AND show its window, tuck the launcher just behind it, and bring it back when the game closes.
async function watchSteam(g, appid, seq) {
  const stale = () => seq !== launchSeq; // another game was launched (or this one was closed) in the meantime
  let started = false;
  for (let i = 0; i < 90 && !started; i++) { started = (await steamRunning()) === appid; if (stale()) return; if (!started) await sleep(1000); }
  if (stale()) return;
  if (!started) { launcherFront = true; return; }
  active = { g, hwnd: null, paused: false }; // Xbox button works from here on
  let hwnd = null;
  for (let i = 0; i < 15 && !hwnd; i++) { hwnd = g.dir ? await gameWindow(g.dir) : null; if (stale()) return; if (!hwnd) await sleep(2000); } // gives up after ~30s
  await sleep(1000);
  if (stale()) return;
  hwnd = (g.dir && await gameWindow(g.dir)) || hwnd;
  if (stale()) return;
  if (active && active.g.id === g.id) { active.hwnd = hwnd; if (!active.paused) hideLauncher(hwnd || '1'); }
  while ((await steamRunning()) === appid) {
    await sleep(2000);
    if (stale()) return;
    const h = g.dir && await gameWindow(g.dir); // some games swap their small launcher window for the real one
    if (stale()) return;
    if (h && h !== hwnd && active && !active.paused) { hwnd = h; active.hwnd = h; hideLauncher(hwnd); }
  }
  if (!stale()) gameEnded(g);
}

// Number of running processes from the game's install folder.
const procCount = dir => new Promise(res => execFile('powershell', ['-NoProfile', '-Command', `@(${inDir(dir)}).Count`],
  { windowsHide: true }, (err, out) => res(err ? 1 : (parseInt(out) || 0))));

// For launchers with no "running game" signal (Epic): watch the game's install folder instead.
async function watchByDir(g, seq) {
  const stale = () => seq !== launchSeq;
  if (!g.dir) { await sleep(8000); if (!stale()) hideLauncher(); return; }
  let hwnd = null;
  for (let i = 0; i < 30 && !hwnd; i++) { hwnd = await gameWindow(g.dir); if (stale()) return; if (!hwnd) await sleep(2000); } // up to ~60s
  if (!hwnd) { launcherFront = true; return; }
  active = { g, hwnd, paused: false };
  await sleep(1000); if (stale()) return;
  if (active && !active.paused) hideLauncher(hwnd);
  let gone = 0;
  while (gone < 2) {
    await sleep(2000); if (stale()) return;
    if (!active || active.paused) continue;
    const h = await gameWindow(g.dir);
    if (h && h !== hwnd) { hwnd = h; active.hwnd = h; hideLauncher(h); }
    gone = (await procCount(g.dir)) === 0 ? gone + 1 : 0;
  }
  if (!stale()) gameEnded(g);
}

// The renderer only sends an id; the command to run comes from our own scan results.
ipcMain.handle('game:launch', async (e, id) => {
  const g = cache.get(id);
  if (!g) return false;
  // Picking the game that is already running/paused just goes back to it.
  if (active && active.g.id === id) { active.paused ? resumeGame() : hideLauncher(active.hwnd || '1', true); return true; }
  const seq = ++launchSeq;
  launcherFront = false; // game is starting: stop steering the launcher with the controller
  await quitGame(); // picking a different game closes the one that was running or paused
  if (seq !== launchSeq) return false;
  const st = load(); st[id] = Math.floor(Date.now() / 1000); save(st);
  if (g.uri) {
    await shell.openExternal(g.uri);
    if (id.startsWith('steam:')) watchSteam(g, Number(id.slice(6)), seq);
    else watchByDir(g, seq);
  } else if (g.exe) {
    const child = spawn(g.exe, g.args || [], { cwd: g.cwd, detached: true, stdio: 'ignore' });
    // Programs that need administrator rights can't be started this way: let Windows ask for permission instead.
    child.on('error', () => { shell.openPath(g.exe); });
    child.unref();
    if (g.dir) watchByDir(g, seq); // same tracking as Epic: wait for the game window, sit behind it, notice when it closes
    else setTimeout(() => { if (seq === launchSeq) hideLauncher(); }, 4000); // no folder to watch: start it and step back
  }
  return true;
});
