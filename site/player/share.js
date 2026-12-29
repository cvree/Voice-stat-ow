// One coach may see what the player picks. There is no server: the player makes a file that only that coach's browser can open.
// The coach's browser holds a key that cannot be copied out of it. The code they send is the public half, so it is no secret.
import { summary } from '../ready/summary.js';
import { cleanEyes, cleanMap, cleanReady, text } from './data.js';
import * as store from './store.js';

export const FORMAT = 'voice-stat-share', VERSION = 1, DAYS = 28, MAX_BYTES = 6e6;
export const ITEMS = { sleep: 'Sleep', heart: 'Heart', eyes: 'Eyes', comms: 'Call counts' };
const CURVE = { name: 'ECDH', namedCurve: 'P-256' }, DAY = 864e5, bytes = s => new TextEncoder().encode(s);
export const plain = message => Object.assign(new Error(message), { plain: true });

const pack = buffer => { let s = ''; const b = new Uint8Array(buffer); for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, ''); };
const unpack = s => { if (typeof s !== 'string' || !/^[\w-]*$/.test(s)) throw plain('That file is damaged.'); return Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0)); };

/* ---------- The code ---------- */
export async function newKey() {
  const pair = await crypto.subtle.generateKey(CURVE, false, ['deriveBits']);
  return { private: pair.privateKey, code: pack(await crypto.subtle.exportKey('raw', pair.publicKey)) };
}
/** Takes a code, or a link or message with one in it. */
export async function readCode(said) {
  const code = String(said).match(/#coach=([\w-]+)/)?.[1] || String(said).trim();
  try { if (code.length !== 87) throw 0; await crypto.subtle.importKey('raw', unpack(code), CURVE, true, []); } catch { throw plain('That is not a coach code. Ask your coach to send it again.'); }
  return code;
}
/** Sixteen digits both sides can read out. A code swapped on the way gives other digits. */
export async function digits(code) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', unpack(code)));
  return Array.from({ length: 4 }, (_, i) => String((hash[i * 3] << 16 | hash[i * 3 + 1] << 8 | hash[i * 3 + 2]) % 10000).padStart(4, '0')).join(' ');
}

/* ---------- What goes in ---------- */
const since = (day, days) => new Date(Date.parse(`${day}T12:00:00Z`) - days * DAY).toISOString().slice(0, 10);
export const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Only what is switched on, only the last 28 days, and only what the coach's cards show. Built field by field, so a new field is never shared by accident. */
export function choose({ maps = [], ready = [], beats = [], eyes = [] }, items, name, now = new Date()) {
  const day = localDay(now), from = since(day, DAYS), recent = x => { const t = Date.parse(x.at); return t > now - DAYS * DAY && t <= now.getTime() + DAY; };
  const on = k => items[k] === true, out = { name: text(name, 60), day, items: Object.keys(ITEMS).filter(on) }, played = maps.filter(recent);
  // No quotes: a line can be a teammate's, and they agreed to nothing here.
  if (on('comms')) out.maps = played.map((m, i) => ({ id: `map-${i + 1}`, at: m.at, map: m.map, hero: m.hero, fights: m.fights, job: m.job, picked: m.picked, counts: m.counts, times: m.times }));
  const nights = ready.filter(r => r.id > from && r.id <= day), of = (r, k) => r.from?.[k] ?? r.source;
  if (on('sleep') || on('heart')) out.ready = nights.map(r => ({
    id: r.id, sleep: on('sleep') && r.sleep ? { minutes: r.sleep.minutes } : null, resting: on('heart') ? r.resting : null, hrv: on('heart') ? r.hrv : null, source: 'Watch',
    // Which watch it was only matters where two numbers are compared.
    ...(on('heart') && { from: { resting: of(r, 'resting'), hrv: of(r, 'hrv') } })
  })).filter(r => r.sleep || r.resting || r.hrv);
  if (on('heart')) { const h = summary({ beats, comms: played, today: day }).heart; out.heart = h && { map: h.map, seconds: h.seconds, points: h.points, low: h.low, high: h.high, fights: h.fights, hit: h.hit, n: h.n }; }
  if (on('eyes')) {
    const last = eyes.filter(e => e?.measures && recent(e)).sort((a, b) => a.at < b.at ? 1 : -1)[0], m = last?.measures;
    out.eyes = last ? [{ id: 'eyes', at: last.at, check: { pass: last.check?.pass === true }, measures: { hudChecks: { n: m.hudChecks?.n ?? 0, hit: m.hudChecks?.hit ?? 0 }, share: Object.fromEntries(['middle', 'killfeed', 'objective', 'ult', 'health', 'abilities'].map(k => [k, Number(m.share?.[k]) || 0])) } }] : [];
  }
  return out;
}
/** The switched-on parts that have something in them. */
export const filled = x => x.items.filter(k => k === 'comms' ? x.maps.length : k === 'eyes' ? x.eyes.length : k === 'sleep' ? x.ready.some(r => r.sleep) : x.heart || x.ready.some(r => r.resting || r.hrv));

/* ---------- The locked file ---------- */
async function lock(privateKey, theirs, salt, use) {
  const peer = await crypto.subtle.importKey('raw', theirs, CURVE, true, []), secret = await crypto.subtle.deriveBits({ name: 'ECDH', public: peer }, privateKey, 256);
  const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: bytes(`${FORMAT} ${VERSION}`) }, base, { name: 'AES-GCM', length: 256 }, false, [use]);
}
const joined = (...list) => new Uint8Array(list.flatMap(x => [...x]));
// The outside of the file is sealed with the inside: change the date, the version or who it is for, and it no longer opens.
const outside = f => bytes(JSON.stringify([f.format, f.version, f.made, f.to, f.from]));

export async function seal(content, code, now = new Date()) {
  const pair = await crypto.subtle.generateKey(CURVE, false, ['deriveBits']), mine = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)), theirs = unpack(code), iv = crypto.getRandomValues(new Uint8Array(12));
  const file = { format: FORMAT, version: VERSION, made: now.toISOString(), to: await digits(code), from: pack(mine) };
  const key = await lock(pair.privateKey, theirs, joined(theirs, mine), 'encrypt');
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: outside(file) }, key, bytes(JSON.stringify(content)));
  return JSON.stringify({ ...file, iv: pack(iv), data: pack(data) });
}

const number = (x, low, high) => typeof x === 'number' && x >= low && x <= high ? x : null, list = x => Array.isArray(x) ? x : [];
function cleanHeart(h) {
  if (!h || typeof h !== 'object') return null;
  const seconds = number(h.seconds, 1, 7200), points = list(h.points).filter(p => Array.isArray(p) && number(p[0], 0, 7200) !== null && number(p[1], 20, 260) !== null).slice(0, 20000).map(p => [p[0], p[1]]);
  if (!seconds || points.length < 2) return null;
  const fights = list(h.fights).filter(f => number(f?.start, 0, 7200) !== null && number(f?.end, f.start, 7200) !== null).slice(0, 200).map(f => ({ start: f.start, end: f.end, rose: typeof f.rose === 'boolean' ? f.rose : null }));
  const told = fights.filter(f => f.rose !== null), bpm = points.map(p => p[1]);
  return { map: text(h.map, 60), seconds, points, fights, low: Math.min(...bpm), high: Math.max(...bpm), hit: told.filter(f => f.rose).length, n: told.length };
}
/** Opens a file with this browser's key. Whoever made it is not proven, so its content is checked like any other file. */
export async function open(source, key, now = new Date()) {
  const no = 'That is not an update from a player.';
  let f;
  if (typeof source !== 'string' || source.length > MAX_BYTES) throw plain(no);
  try { f = JSON.parse(source); } catch { throw plain(no); }
  if (f?.format !== FORMAT) throw plain(no);
  if (f.version !== VERSION) throw plain(f.version > VERSION ? 'That file comes from a newer page. Reload this one, then try again.' : 'That file is damaged.');
  const made = typeof f.made === 'string' ? Date.parse(f.made) : NaN;
  if (!Number.isFinite(made) || new Date(made).toISOString() !== f.made) throw plain('That file is damaged.');
  if (f.to !== await digits(key.code)) throw plain('That file is for another coach, or for an older code of yours.');
  let x;
  try {
    const from = unpack(f.from), unlock = await lock(key.private, from, joined(unpack(key.code), from), 'decrypt');
    x = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unpack(f.iv), additionalData: outside(f) }, unlock, unpack(f.data))));
  } catch { throw plain('That file was changed or damaged on the way. Ask for a new one.'); }
  if (now - made > DAYS * DAY) throw plain('That file is more than 28 days old. Ask for a new one.');
  if (made - now > DAY) throw plain('That file has a date in the future. Check the clock on both devices.');
  const items = Object.keys(ITEMS).filter(k => list(x?.items).includes(k)), has = k => items.includes(k), day = localDay(new Date(made)), named = /^\d{4}-\d{2}-\d{2}$/.test(x?.day) && Math.abs(Date.parse(x.day) - made) < 2 * DAY ? x.day : day;
  const ready = list(x?.ready).slice(0, 60).map(cleanReady).filter(Boolean).map(r => ({ ...r, sleep: has('sleep') ? r.sleep : null, resting: has('heart') ? r.resting : null, hrv: has('heart') ? r.hrv : null }));
  return {
    name: text(x?.name, 60) || 'A player', made: f.made, today: named, items, maps: has('comms') ? list(x.maps).slice(0, 1000).map(cleanMap).filter(Boolean) : [], ready,
    beats: [], heart: has('heart') ? cleanHeart(x.heart) : null, eyes: has('eyes') ? list(x.eyes).slice(0, 60).map(cleanEyes).filter(Boolean) : []
  };
}

/* ---------- Who has access, kept on the player's device ---------- */
const ID = 'coach';
export const none = () => Object.fromEntries(Object.keys(ITEMS).map(k => [k, false]));
export const access = async () => await store.get('settings', ID) || null;
/** The one coach. Saving another one takes the place of the first. */
export async function allow({ code, name, player, items }) {
  const on = Object.fromEntries(Object.keys(ITEMS).map(k => [k, items?.[k] === true])), a = { id: ID, code: await readCode(code), name: text(name, 40) || 'Your coach', player: text(player, 60), items: on };
  // Switching something off must always work, so only what is newly on needs the answer.
  const old = await access(), fresh = ['sleep', 'heart', 'eyes'].some(k => on[k] && !(old?.code === a.code && old.items[k]));
  if (fresh && !await adult()) throw plain('Sleep, heart and eye data can be shared by players who are 18 or over.');
  await store.put('settings', a);
  return a;
}
export const takeBack = () => store.remove('settings', ID);
// The same answer the Ready page asks for and keeps.
export const adult = async () => (await store.get('settings', 'ready'))?.adult === true;
export const isAdult = async () => store.put('settings', { ...await store.get('settings', 'ready'), id: 'ready', adult: true });

/** One update for the coach. Reads who has access at that moment, so nothing goes out after it was taken back. */
export async function makeUpdate(now = new Date()) {
  const a = await access();
  if (!a) throw plain('No coach has access.');
  if (!Object.values(a.items).some(Boolean)) throw plain('Switch on something to share first.');
  if ((a.items.sleep || a.items.heart || a.items.eyes) && !await adult()) throw plain('Sleep, heart and eye data can be shared by players who are 18 or over.');
  const [maps, ready, beats, eyes] = await Promise.all(['comms', 'ready', 'beats', 'eyes'].map(store.all)), content = choose({ maps, ready, beats, eyes }, a.items, a.player, now), inside = filled(content);
  if (!inside.length) throw plain('There is nothing from the last 28 days to share yet.');
  return { text: await seal(content, a.code, now), name: `voice-stat-update-${content.day}.json`, inside, coach: a.name };
}

/** The coach's name when they may see this kind: sleep, heart, eyes or comms. Otherwise null. */
export const sharedWith = async kind => { const a = await access().catch(() => null); return a?.items[kind] ? a.name : null; };
/** The line on a card. ready is two kinds in one card, so it says which half is shared. */
export function whoSees(a, card) {
  const on = (card === 'ready' ? ['sleep', 'heart'] : [card]).filter(k => a?.items[k]);
  return !on.length ? 'Only you see this' : card === 'ready' && on.length < 2 ? `You and ${a.name} see your ${on[0]}` : `You and ${a.name} see this`;
}
/** Keeps the line on another page right, also after coming back to it. */
export function showWho(node, card) {
  const draw = async () => { node.textContent = whoSees(await access().catch(() => null), card); };
  addEventListener('pageshow', draw); document.addEventListener('visibilitychange', () => { if (!document.hidden) draw(); });
  return draw();
}
