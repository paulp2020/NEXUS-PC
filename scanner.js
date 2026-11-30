// Finds installed games from each launcher's local files. No sign-in needed.
const fs = require('fs'), path = require('path'), { execFile } = require('child_process');

const reg = args => new Promise(res => execFile('reg', args, { windowsHide: true }, (err, out) => res(err ? '' : out)));
const readDir = d => { try { return fs.readdirSync(d); } catch { return []; } };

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

async function scanAll() {
  const parts = await Promise.all([steam(), epic(), gog()].map(p => p.catch(() => [])));
  const byId = new Map();
  for (const g of parts.flat()) if (!byId.has(g.id)) byId.set(g.id, g);
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
}
module.exports = { scanAll };
