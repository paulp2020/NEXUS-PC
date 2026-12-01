// Reads a game's achievements from the files the Steam client keeps on this PC
// (Steam\appcache\stats\UserGameStats_<account>_<app>.bin = what you unlocked,
//  UserGameStatsSchema_<app>.bin = names, descriptions and icons).
const fs = require('fs'), path = require('path');

// Steam's binary KeyValues format.
function parseBinaryKV(buf) {
  let p = 0;
  const cstr = () => { const e = buf.indexOf(0, p); const s = buf.toString('utf8', p, e < 0 ? buf.length : e); p = (e < 0 ? buf.length : e) + 1; return s; };
  const wstr = () => { let e = p; while (e + 1 < buf.length && !(buf[e] === 0 && buf[e + 1] === 0)) e += 2; const s = buf.toString('utf16le', p, e); p = e + 2; return s; };
  function obj() {
    const o = {};
    while (p < buf.length) {
      const t = buf[p++];
      if (t === 8) return o; // end of this object
      const k = cstr();
      switch (t) {
        case 0: o[k] = obj(); break;
        case 1: o[k] = cstr(); break;
        case 2: o[k] = buf.readInt32LE(p); p += 4; break;
        case 3: o[k] = buf.readFloatLE(p); p += 4; break;
        case 4: case 6: o[k] = buf.readUInt32LE(p); p += 4; break;
        case 5: o[k] = wstr(); break;
        case 7: o[k] = Number(buf.readBigUInt64LE(p)); p += 8; break;
        case 10: o[k] = Number(buf.readBigInt64LE(p)); p += 8; break;
        default: throw new Error('unknown KV type ' + t);
      }
    }
    return o;
  }
  return obj();
}

const text = v => (typeof v === 'string' ? v : v && typeof v === 'object' ? (v.english || Object.values(v).find(x => typeof x === 'string') || '') : '');
const iconUrl = (app, f) => f ? `https://cdn.akamai.steamstatic.com/steamcommunity/public/images/apps/${app}/${/\.\w{3,4}$/.test(f) ? f : f + '.jpg'}` : '';

// Returns { total, unlocked, list } or null when the Steam files for this game aren't there.
function localAchievements(steamRoot, accountId, appId) {
  try {
    const dir = path.join(steamRoot, 'appcache', 'stats');
    const schema = parseBinaryKV(fs.readFileSync(path.join(dir, `UserGameStatsSchema_${appId}.bin`)));
    const user = parseBinaryKV(fs.readFileSync(path.join(dir, `UserGameStats_${accountId}_${appId}.bin`)));
    const stats = (schema[String(appId)] || Object.values(schema)[0] || {}).stats || {};
    const mine = user.cache || Object.values(user)[0] || {};
    const list = [];
    for (const [statId, st] of Object.entries(stats)) {
      if (!st || typeof st !== 'object' || !st.bits) continue;
      const have = mine[statId] || {}, times = have.AchievementTimes || {}, data = Number(have.data) || 0;
      const keys = Object.keys(st.bits).map(Number);
      // Some schemas number their bits from 1 while the unlock data starts at 0: line them up if so.
      const set = Object.keys(times).map(Number);
      const shift = set.length && set.some(b => !keys.includes(b)) && set.every(b => keys.includes(b + 1)) ? 1 : 0;
      for (const [bitKey, a] of Object.entries(st.bits)) {
        const bit = Number(bitKey) - shift, d = a.display || {}, time = Number(times[bit]) || 0;
        const unlocked = time > 0 || (bit >= 0 && bit < 32 && ((data >>> bit) & 1) === 1);
        list.push({ name: text(d.name) || a.name || ('Achievement ' + bitKey), desc: text(d.desc), unlocked, time,
          icon: iconUrl(appId, unlocked ? d.icon : (d.icon_gray || d.icon)), hidden: String(d.hidden) === '1' });
      }
    }
    return list.length ? { total: list.length, unlocked: list.filter(a => a.unlocked).length, list } : null;
  } catch { return null; }
}

module.exports = { localAchievements, parseBinaryKV };
