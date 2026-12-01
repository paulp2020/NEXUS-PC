// Finds installed games from each launcher's local files. No sign-in needed.
const fs = require('fs'), path = require('path'), crypto = require('crypto'), { execFile } = require('child_process');

const reg = args => new Promise(res => execFile('reg', args, { windowsHide: true }, (err, out) => res(err ? '' : out)));
const readDir = d => { try { return fs.readdirSync(d); } catch { return []; } };
const readEnts = d => { try { return fs.readdirSync(d, { withFileTypes: true }); } catch { return []; } };
const hash = s => crypto.createHash('sha1').update(String(s).toLowerCase()).digest('hex').slice(0, 12);

// Minimal parser for Valve's text KeyValues format (.vdf / .acf)
function vdf(text) {
  const root = {}, stack = [root]; let key = null;
  for (const m of text.matchAll(/"((?:[^"\\]|\\.)*)"|([{}])/g)) {
    if (m[2] === '{') { const o = {}; stack[stack.length - 1][key] = o; stack.push(o); key = null; }
    else if (m[2] === '}') { stack.pop(); key = null; }
    else if (key === null) key = m[1].replace(/\\\\/g, '\\');
    else { stack[stack.length - 1][key] = m[1].replace(/\\\\/g, '\\'); key = null; }
  }
  return root;
}

async function steam() {
  const out = await reg(['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath']);
  const m = out.match(/SteamPath\s+REG_SZ\s+(.+)/);
  const root = path.normalize((m ? m[1] : 'C:\\Program Files (x86)\\Steam').trim());
  let libs = [root];
  try {
    const v = vdf(fs.readFileSync(path.join(root, 'steamapps', 'libraryfolders.vdf'), 'utf8')).libraryfolders;
    libs = [...new Set([root, ...Object.values(v).map(l => (typeof l === 'object' ? l.path : l)).filter(Boolean)])];
  } catch {}
  // Same folder can appear twice with different capitalisation (registry vs libraryfolders.vdf)
  libs = libs.filter((p, i) => libs.findIndex(q => path.normalize(q).toLowerCase() === path.normalize(p).toLowerCase()) === i);
  const skip = /Steamworks Common|Proton|Steam Linux Runtime|Steam Controller/i, games = [];
  for (const lib of libs) {
    const dir = path.join(lib, 'steamapps');
    for (const f of readDir(dir).filter(f => /^appmanifest_\d+\.acf$/.test(f))) {
      try {
        const a = vdf(fs.readFileSync(path.join(dir, f), 'utf8')).AppState;
        if (!a || skip.test(a.name) || !(Number(a.StateFlags) & 4)) continue;
        const cdn = `https://cdn.akamai.steamstatic.com/steam/apps/${a.appid}/`;
        games.push({
          id: 'steam:' + a.appid, name: a.name, launcher: 'Steam',
          uri: 'steam://rungameid/' + a.appid, dir: a.installdir ? path.join(dir, 'common', a.installdir) : undefined, lastPlayed: Number(a.LastPlayed) || 0,
          art: { poster: cdn + 'library_600x900.jpg', wide: cdn + 'header.jpg', hero: cdn + 'library_hero.jpg' }
        });
      } catch {}
    }
  }
  return games;
}

async function steamRoot() {
  const out = await reg(['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath']);
  const m = out.match(/SteamPath\s+REG_SZ\s+(.+)/);
  return path.normalize((m ? m[1] : 'C:\\Program Files (x86)\\Steam').trim());
}

// Steam account ids (SteamID64) on this PC, most recently used first, from Steam's own login file.
async function steamUsers() {
  const out = await reg(['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath']);
  const m = out.match(/SteamPath\s+REG_SZ\s+(.+)/);
  const root = path.normalize((m ? m[1] : 'C:\\Program Files (x86)\\Steam').trim());
  try {
    const users = vdf(fs.readFileSync(path.join(root, 'config', 'loginusers.vdf'), 'utf8')).users || {};
    return Object.keys(users).filter(k => /^\d{15,}$/.test(k)).sort((a, b) => Number((users[b] || {}).MostRecent || 0) - Number((users[a] || {}).MostRecent || 0));
  } catch { return []; }
}

async function epic() {
  const dir = path.join(process.env.ProgramData || 'C:\\ProgramData', 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests');
  const games = [];
  for (const f of readDir(dir).filter(f => f.endsWith('.item'))) {
    try {
      const m = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      if (m.bIsIncompleteInstall || (m.AppCategories && !m.AppCategories.includes('games'))) continue;
      games.push({
        id: 'epic:' + m.AppName, name: m.DisplayName, launcher: 'Epic', lastPlayed: 0, dir: m.InstallLocation || undefined,
        uri: `com.epicgames.launcher://apps/${m.CatalogNamespace}%3A${m.CatalogItemId}%3A${m.AppName}?action=launch&silent=true`
      });
    } catch {}
  }
  return games;
}

async function gog() {
  const out = await reg(['query', 'HKLM\\SOFTWARE\\WOW6432Node\\GOG.com\\Games', '/s']);
  return out.split(/\r?\n(?=HKEY_)/).map(block => {
    const o = {};
    for (const l of block.split(/\r?\n/)) { const m = l.match(/^\s+(\w+)\s+REG_\w+\s+(.*)$/); if (m) o[m[1]] = m[2].trim(); }
    return o;
  }).filter(o => o.gameName && o.exe)
    .map(o => ({ id: 'gog:' + o.gameID, name: o.gameName, launcher: 'GOG', exe: o.exe, cwd: o.path, dir: o.path, lastPlayed: 0 }));
}

// ---- Generic helpers for games that aren't tied to a launcher's own database ----
const JUNK = /^(unins|uninst|setup|dxsetup|dxwebsetup|vc_?redist|vcredist|dotnet|crashreport|crashhandler|unitycrash|unrealcef|ue4prereq|oalinst|installer|updater|cefsub|easyanticheat|eac_|battleye|be_|launcher_helper|notification_helper|redist)/i;
const SKIPDIR = /^(redist|_commonredist|commonredist|directx|vcredist|__installer|engine|support|logs|data|content|paks|movies|localization|\.)/i;

// The game's main program = the biggest sensible .exe within a few folders of its root.
function bestExe(dir, maxDepth = 3) {
  let best = null;
  const walk = (d, lvl) => {
    for (const e of readEnts(d)) {
      const p = path.join(d, e.name);
      if (e.isFile() && /\.exe$/i.test(e.name) && !JUNK.test(e.name)) {
        let sz = 0; try { sz = fs.statSync(p).size; } catch {}
        if (sz > 100000 && (!best || sz > best.sz)) best = { p, sz };
      } else if (e.isDirectory() && lvl < maxDepth && !SKIPDIR.test(e.name)) walk(p, lvl + 1);
    }
  };
  walk(dir, 0);
  return best && best.p;
}

// A folder we can safely use to watch for the game's processes (never a drive root or a shared system folder).
function watchDir(dir) {
  const d = path.normalize(dir).replace(/[\\/]+$/, '').toLowerCase();
  const shared = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.windir, process.env.USERPROFILE, process.env.USERPROFILE && path.join(process.env.USERPROFILE, 'Desktop')]
    .filter(Boolean).map(x => path.normalize(x).replace(/[\\/]+$/, '').toLowerCase());
  return path.parse(d).root.toLowerCase().replace(/[\\/]+$/, '') === d || shared.includes(d) ? undefined : path.normalize(dir).replace(/[\\/]+$/, '');
}

// "D:\\Games" -> every sub-folder that contains a game program becomes a game.
function folderGames(folders) {
  const out = [];
  for (const f of folders || []) {
    for (const e of readEnts(f)) {
      if (!e.isDirectory() || /^\./.test(e.name)) continue;
      const dir = path.join(f, e.name), exe = bestExe(dir);
      if (exe) out.push({ id: 'folder:' + hash(exe), name: e.name, launcher: 'PC', exe, cwd: path.dirname(exe), dir, lastPlayed: 0 });
    }
  }
  return out;
}

// Games the player added by hand with "Add a game".
function customGames(list) {
  return (list || []).filter(c => c && c.exe && fs.existsSync(c.exe)).map(c => ({
    id: c.id, name: c.name, launcher: 'PC', exe: c.exe, args: c.args || [], cwd: c.cwd || path.dirname(c.exe),
    dir: watchDir(path.dirname(c.exe)), lastPlayed: 0
  }));
}

// Ubisoft Connect keeps an install list in the registry; the game starts through the launcher.
async function ubisoft() {
  const out = await reg(['query', 'HKLM\\SOFTWARE\\WOW6432Node\\Ubisoft\\Launcher\\Installs', '/s']);
  const games = [];
  for (const block of out.split(/\r?\n(?=HKEY_)/)) {
    const id = (block.match(/Installs\\(\d+)/) || [])[1], d = (block.match(/InstallDir\s+REG_SZ\s+(.+)/) || [])[1];
    if (!id || !d) continue;
    const dir = path.normalize(d.trim().replace(/[\\/]+$/, ''));
    if (fs.existsSync(dir)) games.push({ id: 'ubisoft:' + id, name: path.basename(dir), launcher: 'Ubisoft', uri: `uplay://launch/${id}/0`, dir, lastPlayed: 0 });
  }
  return games;
}

// EA app / Origin games register an "Install Dir" under "EA Games".
async function ea() {
  const games = [];
  for (const root of ['HKLM\\SOFTWARE\\WOW6432Node\\EA Games', 'HKLM\\SOFTWARE\\EA Games']) {
    const out = await reg(['query', root, '/s']);
    for (const block of out.split(/\r?\n(?=HKEY_)/)) {
      const key = (block.match(/^HKEY_[^\r\n]*\\EA Games\\([^\\\r\n]+)/) || [])[1], d = (block.match(/Install Dir\s+REG_SZ\s+(.+)/) || [])[1];
      if (!key || !d) continue;
      const dir = path.normalize(d.trim().replace(/[\\/]+$/, '')), exe = fs.existsSync(dir) && bestExe(dir);
      if (exe) games.push({ id: 'ea:' + hash(dir), name: key, launcher: 'EA', exe, cwd: path.dirname(exe), dir, lastPlayed: 0 });
    }
  }
  return games;
}

async function scanAll(extra = {}) {
  const parts = await Promise.all([steam(), epic(), gog(), ubisoft(), ea(),
    Promise.resolve().then(() => folderGames(extra.folders)), Promise.resolve().then(() => customGames(extra.custom))].map(p => p.catch(() => [])));
  // The same game can show up twice (e.g. a Ubisoft game installed through Steam): keep the first, matching by id or install folder.
  const byId = new Map(), dirs = new Set();
  for (const g of parts.flat()) {
    const d = g.dir && path.normalize(g.dir).toLowerCase();
    if (byId.has(g.id) || (d && dirs.has(d))) continue;
    byId.set(g.id, g); if (d) dirs.add(d);
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
}
module.exports = { scanAll, folderGames, steamUsers, steamRoot };
