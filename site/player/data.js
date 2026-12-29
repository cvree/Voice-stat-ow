// The player's file: read it, check it, merge it, write it. Pure, so it runs in tests.
// Everything in a file is untrusted. Only known fields of the right type get through, and the page draws text as text.
export const FORMAT = 'voice-stat-player', VERSION = 1, MAX_BYTES = 200e6; // Years of maps, nights and heartbeats fit. More than this and a phone's browser gives up while reading.
const MAX = { maps: 3000, lines: 400, setups: 100, own: 4000, points: 100000 };
const DAY = /^\d{4}-\d{2}-\d{2}$/, KEY = /^[a-z][\w-]{0,39}$/i;

export const text = (x, most = 300) => typeof x === 'string' ? x.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]+/g, ' ').trim().slice(0, most) : '';
const number = (x, low = 0, high = 1e6) => typeof x === 'number' && Number.isFinite(x) && x >= low && x <= high ? x : null;
const plain = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const list = x => Array.isArray(x) ? x : [];
const when = x => typeof x === 'string' && x.length < 40 && Number.isFinite(Date.parse(x)) ? new Date(x).toISOString() : null;
const pairs = (x, fix) => Object.fromEntries(Object.entries(plain(x) ? x : {}).filter(([k]) => KEY.test(k) && !(k in Object.prototype)).slice(0, 60).map(([k, v]) => [k, fix(v)]).filter(([, v]) => v !== null));

function count(x) {
  const n = number(x?.n), hit = number(x?.hit);
  return Number.isInteger(n) && Number.isInteger(hit) && hit <= n ? { n, hit } : null;
}
const words = x => ({ t: number(x.t, 0, 1e5), text: text(x.text), by: text(x.by, 60) });
const line = x => plain(x) ? { hit: x.hit === true || x.hit === 1, fight: number(x.fight, 0, 999), ...words(x), ...(plain(x.to) && { to: words(x.to) }), ...(text(x.note) && { note: text(x.note) }) } : null;

// When the map was played, if the bot knows. The Ready page lays heart rate over it.
function clockOf(x) {
  const start = when(x?.start), end = when(x?.end);
  return start ? { clock: { start, ...(end && { end }), fights: list(x.fights).filter(f => Array.isArray(f) && number(f[0]) !== null && number(f[1]) !== null).slice(0, 200).map(f => [f[0], f[1]]) } } : {};
}
/** One map, or null when it is not one. */
export function cleanMap(x) {
  const id = text(x?.id, 160), at = when(x?.at);
  if (!plain(x) || !id || !at) return null;
  const job = plain(x.job) && KEY.test(x.job.id) && !(x.job.id in Object.prototype) ? { id: x.job.id, title: text(x.job.title, 80), say: text(x.job.say, 160) } : null;
  return {
    id, at, map: text(x.map, 60), hero: text(x.hero, 40), fights: number(x.fights, 0, 999) ?? 0, job, picked: x.picked === true, ...(text(x.me, 60) && { me: text(x.me, 60) }),
    counts: pairs(x.counts, count),
    times: pairs(x.times, v => Array.isArray(v) ? v.map(s => number(s, 0, 3600)).filter(s => s !== null).slice(0, MAX.lines) : null),
    lines: pairs(x.lines, v => Array.isArray(v) ? v.map(line).filter(Boolean).slice(0, MAX.lines) : null),
    setups: list(x.setups).filter(plain).slice(0, MAX.setups).map(s => ({ fight: number(s.fight, 0, 999), text: text(s.text) })),
    ...clockOf(x.clock)
  };
}

// The private parts only travel in a file the player exported here, to move to another device.
const MOMENT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/, moment = x => typeof x === 'string' && MOMENT.test(x) && Number.isFinite(Date.parse(x)) ? x : null;
export function cleanReady(x) {
  if (!plain(x) || !DAY.test(x.id)) return null;
  // A bedtime keeps the clock it was read on, so the moments stay as they were written.
  const minutes = number(x.sleep?.minutes, 1, 1440), from = plain(x.from) ? Object.fromEntries(['sleep', 'resting', 'hrv'].filter(k => typeof x.from[k] === 'string').map(k => [k, text(x.from[k], 60)])) : null;
  return { id: x.id, sleep: minutes ? { start: moment(x.sleep.start), end: moment(x.sleep.end), minutes } : null, resting: number(x.resting, 20, 250), hrv: number(x.hrv, 1, 1000), source: text(x.source, 60), ...(from && { from }) };
}
const pulse = x => list(x).filter(p => Array.isArray(p) && number(p[0], 0, 1e13) !== null && number(p[1], 20, 260) !== null).slice(0, MAX.points).map(p => [p[0], p[1]]);
// parts says which device each beat came from. Without it, disconnecting one device could not take its beats out.
const cleanBeats = x => plain(x) && DAY.test(x.id) ? { id: x.id, source: text(x.source, 60), points: pulse(x.points), ...(plain(x.parts) && { parts: Object.fromEntries(Object.entries(x.parts).slice(0, 10).map(([s, p]) => [text(s, 60), pulse(p)])) }) } : null;
// An eye record has a shape of its own, so it is copied as numbers, short text and nothing else.
function copy(x, depth = 0) {
  if (typeof x === 'number') return Number.isFinite(x) ? x : null;
  if (typeof x === 'boolean') return x;
  if (typeof x === 'string') return text(x, 2e6);
  if (depth > 8 || x === null || typeof x !== 'object') return null;
  if (Array.isArray(x)) return x.slice(0, MAX.points).map(v => copy(v, depth + 1));
  return Object.fromEntries(Object.entries(x).filter(([k]) => !(k in Object.prototype)).slice(0, 200).map(([k, v]) => [k.slice(0, 60), copy(v, depth + 1)]));
}
export const cleanEyes = x => plain(x) && text(x.id, 160) && when(x.at) ? { ...copy(x), id: text(x.id, 160), at: when(x.at) } : null;
const OWN = { ready: cleanReady, beats: cleanBeats, eyes: cleanEyes };

export const TOO_BIG = 'That file is over 200 MB, too big to open here. Nothing was changed.';
/** What is already on this device goes through the same check as a file, without a limit: nothing kept may ever go missing. */
export const readKept = maps => maps.map(cleanMap).filter(Boolean);
/** Reads a file's text. Gives { player, maps, own, skipped } or { error } in words for the player. */
export function readFile(source) {
  const no = error => ({ error });
  if (typeof source !== 'string' || !source.trim()) return no('That file is empty.');
  if (source.length > MAX_BYTES) return no(TOO_BIG);
  let x;
  try { x = JSON.parse(source.replace(/^\uFEFF/, '')); } catch { return no('That is not a player file. Type /scrim me in Discord to get yours.'); }
  if (!plain(x) || x.format !== FORMAT) return no('That is not a player file. Type /scrim me in Discord to get yours.');
  if (!Number.isInteger(x.version) || x.version < 1) return no('That file is damaged. Get a new one with /scrim me.');
  if (x.version > VERSION) return no('That file comes from a newer bot. Reload this page, then try again.');
  if (!Array.isArray(x.maps)) return no('That file is damaged. Get a new one with /scrim me.');
  const maps = merge([], x.maps.slice(0, MAX.maps).map(cleanMap).filter(Boolean)).maps;
  const own = Object.fromEntries(Object.entries(OWN).map(([k, fix]) => [k, list(x.own?.[k]).slice(0, MAX.own).map(fix).filter(Boolean)]));
  const kept = Object.values(own).some(l => l.length);
  if (!maps.length && !kept) return no(x.maps.length ? 'No map in that file could be read. Get a new one with /scrim me.' : 'That file has no maps yet. Play one with the bot first.');
  return { player: text(x.player, 60), maps, own, skipped: x.maps.length - maps.length };
}

const sameCounts = (a, b) => { const ids = Object.keys(a); return ids.length === Object.keys(b).length && ids.every(k => a[k].n === b[k]?.n && a[k].hit === b[k]?.hit); };
// The bot leaves out the lines of old maps when a file gets too big. The ones already here stay, as long as they still belong to the same counts.
const fuller = (old, m) => old && !Object.keys(m.lines).length && Object.keys(old.lines).length && sameCounts(old.counts, m.counts) ? { ...m, lines: old.lines, ...(old.me && { me: old.me }) } : m;
/** Same map, same id: the file opened last wins, so nothing is ever counted twice. */
export function merge(old, fresh) {
  const byId = new Map(old.map(m => [m.id, m]));
  let added = 0;
  for (const m of fresh) { if (!byId.has(m.id)) added++; byId.set(m.id, fuller(byId.get(m.id), m)); }
  return { maps: [...byId.values()].sort((a, b) => a.at < b.at ? -1 : a.at > b.at ? 1 : a.id < b.id ? -1 : 1), added, again: fresh.length - added };
}

export const writeFile = ({ player, maps, own }, made = new Date()) => JSON.stringify({ format: FORMAT, version: VERSION, player, made: made.toISOString(), maps, own });
