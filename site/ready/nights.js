// Days, nights, and how records from several sources become one. Pure.
// A day is 'YYYY-MM-DD' where the player was. A moment is ISO with its own offset, so a bedtime abroad stays the bedtime on that clock.
const MIN = 60e3, two = n => String(n).padStart(2, '0');
export const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
/** Milliseconds and an offset in minutes -> '2026-12-01T23:40:00+01:00' */
export function civil(ms, offset) {
  const o = Math.abs(offset);
  return `${new Date(ms + offset * MIN).toISOString().slice(0, 19)}${offset < 0 ? '-' : '+'}${two(Math.floor(o / 60))}:${two(o % 60)}`;
}
export const hereOffset = ms => -new Date(ms).getTimezoneOffset();
export const localDay = (ms = Date.now()) => civil(ms, hereOffset(ms)).slice(0, 10);
/** Minutes past midnight on the player's clock */
export const clock = iso => Number(iso.slice(11, 13)) * 60 + Number(iso.slice(14, 16));

const zones = new Map();
/** Offset in minutes of a named time zone at one moment. Null when the name is unknown. */
export function offsetIn(zone, ms) {
  try {
    if (!zones.has(zone)) zones.set(zone, new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' }));
    const m = zones.get(zone).formatToParts(ms).find(p => p.type === 'timeZoneName').value.match(/([+-])(\d\d):(\d\d)/);
    return m ? (m[1] === '-' ? -1 : 1) * (m[2] * 60 + +m[3]) : 0;
  } catch { return null; }
}

// Awake for less than this in the middle is still one night. Under two hours asleep is a nap, or a watch that was charging.
const GAP = 120 * MIN, NIGHT = 120;
function sessions(parts) {
  const out = [];
  for (const p of [...parts].sort((a, b) => a.start - b.start || b.end - a.end)) {
    const own = p.minutes ?? (p.end - p.start) / MIN;
    let s = out.at(-1);
    if (!s || p.start - s.end >= GAP) out.push(s = { source: p.source, start: p.start, startOffset: p.offset, end: p.end, offset: p.endOffset ?? p.offset, minutes: own, staged: !!p.staged });
    else {
      // Pieces that overlap count once.
      s.minutes += p.start >= s.end ? own : Math.max(0, p.end - s.end) / MIN;
      if (p.end > s.end) { s.end = p.end; s.offset = p.endOffset ?? p.offset; }
      s.staged ||= !!p.staged;
    }
  }
  return out;
}
/** Pieces of sleep [{source,start,end (ms),offset,endOffset?,minutes?,staged?}] -> Map(day woken up -> one night) */
export function nights(parts) {
  const by = Map.groupBy ? Map.groupBy(parts, p => p.source) : parts.reduce((m, p) => m.set(p.source, [...m.get(p.source) || [], p]), new Map());
  // One night comes from one source, never the sum. A device that saw sleep in detail beats an app that guessed.
  const best = [...by.values()].flatMap(sessions).filter(s => s.minutes >= NIGHT).sort((a, b) => b.staged - a.staged || b.minutes - a.minutes || a.start - b.start);
  const kept = [], days = new Map();
  for (const s of best) {
    const day = civil(s.end, s.offset).slice(0, 10);
    if (days.has(day) || kept.some(k => s.start < k.end && k.start < s.end)) continue;
    kept.push(s); days.set(day, { ...s, day, minutes: Math.round(s.minutes) });
  }
  return days;
}
export const asSleep = n => ({ start: civil(n.start, n.startOffset), end: civil(n.end, n.offset), minutes: n.minutes });

const FIELDS = ['sleep', 'resting', 'hrv'];
/** from says which source each number came from, because two devices do not measure HRV the same way. */
export function record(id, source, values) {
  const r = { id, sleep: null, resting: null, hrv: null, source, from: {} };
  for (const f of FIELDS) if (values[f] !== null && values[f] !== undefined) { r[f] = values[f]; r.from[f] = source; }
  return r;
}
const fromOf = (r, f) => r.from ? r.from[f] : r[f] === null || r[f] === undefined ? undefined : r.source;
const has = (names, source) => !!names?.split(' + ').includes(source);
const label = from => [...new Set(Object.values(from).filter(Boolean))].join(' + ');
/** The newest import wins, number by number. What it does not know is kept. */
export function mergeReady(old, now) {
  if (!old) return now;
  const r = { ...old, ...now, from: {} };
  for (const f of FIELDS) { const w = now[f] ?? null; r[f] = w ?? old[f] ?? null; if (r[f] !== null) r.from[f] = fromOf(w === null ? old : now, f); }
  r.source = label(r.from);
  return r;
}
/** The record without one source. Null when nothing is left. */
export function withoutSource(r, source) {
  const out = { ...r, from: {} };
  for (const f of FIELDS) { if (has(fromOf(r, f), source)) out[f] = null; else if (r[f] ?? null) out.from[f] = fromOf(r, f); }
  out.source = label(out.from);
  return out.source ? out : null;
}

// Best first: when two devices saw the same minute, the strap is believed.
const TRUST = ['Heart rate strap', 'Fitbit', 'Apple Health'];
const rank = s => (TRUST.indexOf(s) + 1) || 9;
export function beatsRecord(id, parts) {
  const taken = new Set(), points = [], names = Object.keys(parts).filter(s => parts[s].length).sort((a, b) => rank(a) - rank(b));
  if (!names.length) return null;
  for (const s of names) { const mine = parts[s].filter(([t]) => !taken.has(Math.floor(t / 60))); points.push(...mine); for (const [t] of mine) taken.add(Math.floor(t / 60)); }
  return { id, source: names.join(' + '), points: points.sort((a, b) => a[0] - b[0]), parts: Object.fromEntries(names.map(s => [s, parts[s]])) };
}
export function mergeBeats(old, id, source, points) {
  const parts = { ...old ? old.parts || { [old.source]: old.points } : {} };
  parts[source] = [...new Map([...parts[source] || [], ...points]).entries()].sort((a, b) => a[0] - b[0]);
  return beatsRecord(id, parts);
}
// Beats of two devices that were stored without saying which is which cannot be told apart, so all of them go.
export const beatsWithout = (r, source) => beatsRecord(r.id, Object.fromEntries(Object.entries(r.parts || { [r.source]: r.points }).filter(([s]) => !has(s, source))));
/** [[epoch seconds, bpm]] -> Map(day -> points), one point per five seconds at most */
export function beatsByDay(points, offsetAt = hereOffset, step = 5) {
  const days = new Map(); let last = -1;
  for (const [t, bpm] of [...points].sort((a, b) => a[0] - b[0])) {
    if (Math.floor(t / step) === last || !(bpm >= 25 && bpm <= 250)) continue;
    last = Math.floor(t / step);
    const day = civil(t * 1000, offsetAt(t * 1000)).slice(0, 10);
    if (!days.has(day)) days.set(day, []);
    days.get(day).push([Math.round(t), Math.round(bpm)]);
  }
  return days;
}
