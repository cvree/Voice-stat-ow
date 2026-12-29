// A simple table for any other watch: date, asleep, awake, minutes, resting, hrv. Only the date is required.
import { addDays, civil, clock, hereOffset, record } from './nights.js';

export const SOURCE = 'Your table';
export const TEMPLATE = 'date,asleep,awake,minutes,resting,hrv\r\n2026-01-31,23:30,07:15,440,58,52\r\n';
const NAMES = { date: ['date', 'day'], asleep: ['asleep', 'start', 'sleep_start', 'bedtime'], awake: ['awake', 'end', 'sleep_end', 'wake'], minutes: ['minutes', 'sleep_minutes', 'minutes_asleep'], resting: ['resting', 'resting_hr', 'resting_heart_rate', 'rhr'], hrv: ['hrv', 'rmssd', 'sdnn'] };

export function rows(text) {
  text = text.replace(/^\uFEFF/, '');
  const first = text.split(/\r?\n/, 1)[0], by = [';', '\t', ','].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const out = [[]]; let cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"' && text[i + 1] === '"') { cell += c; i++; } else if (c === '"') quoted = false; else cell += c; }
    else if (c === '"') quoted = true;
    else if (c === by || c === '\n') { out.at(-1).push(cell.trim()); cell = ''; if (c === '\n') out.push([]); }
    else if (c !== '\r') cell += c;
  }
  out.at(-1).push(cell.trim());
  return out.filter(r => r.some(Boolean));
}
const number = (text, low, high) => { const n = text ? Number(text.replace(',', '.')) : NaN; return n >= low && n <= high ? n : null; };
const time = text => { const m = /^([01]?\d|2[0-3]):([0-5]\d)(?::\d\d)?$/.exec(text || ''); return m && `${m[1].padStart(2, '0')}:${m[2]}`; };
const at = (day, hm, offsetOf) => { const guess = Date.parse(`${day}T${hm}:00Z`); return guess - offsetOf(guess - offsetOf(guess) * 60e3) * 60e3; };

export function readCsv(text, offsetOf = hereOffset) {
  const [head = [], ...body] = rows(text), names = head.map(h => h.toLowerCase().replace(/[\s-]+/g, '_'));
  const col = Object.fromEntries(Object.entries(NAMES).map(([k, list]) => [k, names.findIndex(n => list.includes(n))]));
  if (col.date < 0) throw Object.assign(new Error('The first line needs a column called date.'), { plain: true });
  const days = new Map(); let skipped = 0;
  for (const r of body) {
    const g = k => col[k] < 0 ? '' : r[col[k]] || '', day = g('date'), real = /^\d{4}-\d\d-\d\d$/.test(day) && !Number.isNaN(Date.parse(day)) && addDays(day, 0) === day;
    if (!real) { skipped++; continue; }
    const start = time(g('asleep')), end = time(g('awake')); let sleep = null;
    if (start && end) {
      // The date is the day of waking up. Asleep at 23:30 and awake at 07:15 started the day before.
      const to = at(day, end, offsetOf), from = at(start < end ? day : addDays(day, -1), start, offsetOf), whole = Math.round((to - from) / 60e3);
      const minutes = number(g('minutes'), 1, whole) ?? whole;
      if (whole > 0 && whole <= 960) sleep = { start: civil(from, offsetOf(from)), end: civil(to, offsetOf(to)), minutes };
    } else if (number(g('minutes'), 1, 960)) sleep = { start: null, end: null, minutes: number(g('minutes'), 1, 960) };
    const made = record(day, SOURCE, { sleep, resting: number(g('resting'), 25, 150), hrv: number(g('hrv'), 1, 400) });
    if (made.sleep || made.resting || made.hrv) days.set(day, made); else skipped++;
  }
  return { source: SOURCE, ready: [...days.values()].sort((a, b) => a.id < b.id ? -1 : 1), beats: new Map(), skipped };
}
