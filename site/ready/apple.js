// Apple Health: export.zip or export.xml, read as a stream in this browser. The file can be gigabytes, so it is never held whole.
import { addDays, asSleep, beatsByDay, civil, nights, offsetIn, record } from './nights.js';

export const SOURCE = 'Apple Health';
const SLEEP = 'HKCategoryTypeIdentifierSleepAnalysis', REST = 'HKQuantityTypeIdentifierRestingHeartRate', HRV = 'HKQuantityTypeIdentifierHeartRateVariabilitySDNN', BEAT = 'HKQuantityTypeIdentifierHeartRate';
const WANTED = new Set([SLEEP, REST, HRV, BEAT]);
const fail = m => Object.assign(new Error(m), { plain: true });

/** The bytes of export.xml as a stream, whichever file was picked. */
export async function openExport(file) {
  const head = new DataView(await file.slice(0, 4).arrayBuffer());
  if (head.byteLength < 4 || head.getUint32(0, true) !== 0x04034b50) return { stream: file.stream(), size: file.size };
  // The list of files is at the end of a zip. Sizes in the header of the file itself may be missing.
  const from = Math.max(0, file.size - 65557 - 20), tail = new DataView(await file.slice(from).arrayBuffer());
  let end = tail.byteLength - 22;
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw fail('This zip is not complete. Export it again and pick the new file.');
  let size = tail.getUint32(end + 12, true), at = tail.getUint32(end + 16, true);
  if ((size === 0xffffffff || at === 0xffffffff) && end >= 20 && tail.getUint32(end - 20, true) === 0x07064b50) {
    const big = Number(tail.getBigUint64(end - 12, true)), v = new DataView(await file.slice(big, big + 56).arrayBuffer());
    size = Number(v.getBigUint64(40, true)); at = Number(v.getBigUint64(48, true));
  }
  const list = new DataView(await file.slice(at, at + size).arrayBuffer()), found = [];
  for (let i = 0; i + 46 <= list.byteLength && list.getUint32(i, true) === 0x02014b50;) {
    const name = list.getUint16(i + 28, true), extra = list.getUint16(i + 30, true), note = list.getUint16(i + 32, true);
    const e = { method: list.getUint16(i + 10, true), packed: list.getUint32(i + 20, true), full: list.getUint32(i + 24, true), at: list.getUint32(i + 42, true), name: new TextDecoder().decode(new Uint8Array(list.buffer, i + 46, name)) };
    for (let x = i + 46 + name, stop = x + extra; x + 4 <= stop;) {
      const id = list.getUint16(x, true), len = list.getUint16(x + 2, true);
      if (id === 1) { let p = x + 4; for (const k of ['full', 'packed', 'at']) if (e[k] === 0xffffffff) { e[k] = Number(list.getBigUint64(p, true)); p += 8; } }
      x += 4 + len;
    }
    if (/\.xml$/i.test(e.name) && !/export_cda/i.test(e.name)) found.push(e);
    i += 46 + name + extra + note;
  }
  // Some phones translate the file name. The health file is by far the biggest one.
  const e = found.find(f => /(^|\/)export\.xml$/i.test(f.name)) || found.sort((a, b) => b.full - a.full)[0];
  if (!e) throw fail('There is no Apple Health file in this zip.');
  const local = new DataView(await file.slice(e.at, e.at + 30).arrayBuffer()), start = e.at + 30 + local.getUint16(26, true) + local.getUint16(28, true);
  const raw = file.slice(start, start + e.packed).stream();
  if (e.method !== 0 && e.method !== 8) throw fail('This zip is packed in a way this page cannot read.');
  return { stream: raw, size: e.packed, packed: e.method === 8 };
}

const attr = (tag, name) => { const at = tag.indexOf(` ${name}="`); if (at < 0) return ''; const from = at + name.length + 3; return tag.slice(from, tag.indexOf('"', from)); };
/** '2026-12-01 23:40:00 +0100' -> {ms, offset} */
export function appleTime(text) {
  const m = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d) ([+-])(\d\d)(\d\d)$/.exec(text);
  return m && { ms: Date.parse(`${m[1]}T${m[2]}${m[3]}${m[4]}:${m[5]}`), offset: (m[3] === '-' ? -1 : 1) * (m[4] * 60 + +m[5]) };
}

/** Feed it text in pieces of any size. It keeps only whole records of the four kinds, newer than the day given. */
export function recordScanner(since, onRecord) {
  let hold = '', seen = 0;
  const scan = last => {
    let i = 0;
    for (;;) {
      const at = hold.indexOf('<Record', i);
      if (at < 0) { i = Math.max(i, hold.length - 7); break; }
      const next = hold.charCodeAt(at + 7);
      if (Number.isNaN(next)) { i = at; break; }
      if (next > 32) { i = at + 7; continue; }
      // A > may stand inside a quoted value, so the tag ends at the first one with even quotes before it.
      let close = at, quotes = 0;
      do { const c = hold.indexOf('>', close + 1); if (c < 0) { close = -1; break; } for (let q = hold.indexOf('"', close); q >= 0 && q < c; q = hold.indexOf('"', q + 1)) quotes++; close = c; } while (quotes % 2);
      if (close < 0) { i = at; break; }
      const tag = hold.slice(at, close + 1), type = attr(tag, 'type');
      if (!WANTED.has(type) || attr(tag, 'endDate').slice(0, 10) < since) { seen++; i = close + 1; continue; }
      let inside = '';
      if (hold[close - 1] !== '/') { const stop = hold.indexOf('</Record>', close); if (stop < 0) { i = at; break; } inside = hold.slice(close + 1, stop); }
      seen++; onRecord(type, tag, inside); i = close + 1;
    }
    hold = last ? '' : hold.slice(i);
  };
  return { push(text) { hold += text; scan(false); }, end() { scan(true); return seen; } };
}

/** What was scanned -> {ready, beats} */
export function collector() {
  const sleep = [], rest = new Map(), hrv = [], points = [], offsets = new Map();
  return {
    add(type, tag, inside) {
      const from = appleTime(attr(tag, 'startDate')), to = appleTime(attr(tag, 'endDate')), source = attr(tag, 'sourceName') || '?';
      if (!from || !to || to.ms < from.ms) return;
      if (type === SLEEP) {
        const value = attr(tag, 'value');
        // In bed is not asleep, and awake is not either.
        if (!/Asleep/.test(value)) return;
        // Apple writes every date in the zone the phone is in today. The zone slept in is in the notes, when the app kept it.
        const zone = /key="HKTimeZone"\s+value="([^"]+)"/.exec(inside)?.[1];
        const there = ms => (zone && offsetIn(zone, ms)) ?? (from.ms === ms ? from.offset : to.offset);
        sleep.push({ source, start: from.ms, end: to.ms, offset: zone ? there(from.ms) : from.offset, endOffset: zone ? there(to.ms) : to.offset, staged: /Core|Deep|REM/.test(value) });
        return;
      }
      const value = Number(attr(tag, 'value'));
      if (!(value > 0)) return;
      if (type === REST) { const day = civil(to.ms, to.offset).slice(0, 10), had = rest.get(day); if (!had || had.at <= to.ms) rest.set(day, { at: to.ms, value }); }
      else if (type === HRV) hrv.push([to.ms, value, source]);
      else { points.push([from.ms / 1000, value]); offsets.set(Math.floor(from.ms / 36e5), from.offset); }
    },
    result({ beatsSince = '' } = {}) {
      const slept = nights(sleep), days = new Set([...slept.keys(), ...rest.keys()]), ready = [];
      for (const day of [...days].sort()) {
        const n = slept.get(day);
        // Night HRV: readings while asleep only. One reading says little, so two are needed. The middle is taken on the log scale.
        const mine = n ? [...new Map(hrv.filter(([t]) => t >= n.start && t <= n.end).map(h => [`${h[0]}/${h[1]}`, h])).values()] : [];
        const log = mine.length >= 2 ? Math.exp(mine.reduce((s, h) => s + Math.log(h[1]), 0) / mine.length) : null;
        ready.push(record(day, SOURCE, { sleep: n && asSleep(n), resting: rest.has(day) ? Math.round(rest.get(day).value) : null, hrv: log && Math.round(log * 10) / 10 }));
      }
      const beats = beatsByDay(points, ms => offsets.get(Math.floor(ms / 36e5)) ?? 0);
      for (const day of beats.keys()) if (day < beatsSince) beats.delete(day);
      return { source: SOURCE, ready, beats };
    }
  };
}

const breathe = () => new Promise(r => setTimeout(r));
/** Reads the last 120 days, and heart rate of the last 35. onProgress gets 0..1. */
export async function readApple(file, { today, onProgress = () => {}, signal } = {}) {
  const { stream, size, packed } = await openExport(file), all = collector(), scanner = recordScanner(addDays(today, -120), all.add);
  let read = 0;
  let bytes = stream.pipeThrough(new TransformStream({ transform(chunk, out) { read += chunk.byteLength; out.enqueue(chunk); } }));
  if (packed) bytes = bytes.pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = bytes.pipeThrough(new TextDecoderStream()).getReader();
  let since = 0, start = '';
  try {
    for (;;) {
      if (signal?.aborted) { await reader.cancel(); throw signal.reason; }
      const { done, value } = await reader.read();
      if (done) break;
      if (start.length < 4e3 && !(start += value.slice(0, 4e3)).trimStart().startsWith('<')) throw fail('This is not an Apple Health file.');
      scanner.push(value); since += value.length;
      if (since > 4e6) { since = 0; onProgress(Math.min(.99, read / size)); await breathe(); }
    }
  } catch (e) { if (e.plain || signal?.aborted) throw e; throw fail('This file is damaged or not complete. Export it again and pick the new file.'); }
  if (!scanner.end()) throw fail('This is not an Apple Health file.');
  onProgress(1);
  return all.result({ beatsSince: addDays(today, -35) });
}
