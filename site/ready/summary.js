// Everything the Ready page and the small card on the player page say, as plain data. Pure: no page, no store, no clock of its own.
// Nothing here is a score, a forecast or a diagnosis, and nothing compares two players.
import { addDays, clock } from './nights.js';

export const RULES = {
  // Nights that count as "your last 28", and how many of them are needed before the page says what is usual.
  usualDays: 28, need: 14,
  // Usual range = mean plus or minus 2 standard deviations of the 28 days before, HRV on the log scale.
  // About 1 ordinary night in 20 still falls outside. floor stops a very steady player from being "outside" by one beat.
  band: 2, floor: { resting: 1, hrv: .05 },
  // A night this many minutes under the player's own usual is a short one.
  short: 60, bedtime: 30, compare: 10, rise: 5, run: 4, sleepGoal: 420
};
const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
const median = a => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const turn = m => ((m + 720) % 1440 + 1440) % 1440 - 720; // minutes on a clock face, -720..719
/** The middle of some bedtimes. 23:50 and 00:10 make 00:00, not noon. */
export function middleTime(times) {
  const a = times.map(t => t / 1440 * 2 * Math.PI), x = mean(a.map(Math.cos)), y = mean(a.map(Math.sin));
  return Math.hypot(x, y) < .1 ? null : Math.round((Math.atan2(y, x) / 2 / Math.PI * 1440 + 1440) % 1440) % 1440;
}
export const hm = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** One number against the player's own usual range. Only numbers from the same source are compared. */
export function range(ready, field, today, rules = RULES) {
  const src = r => r.from?.[field] ?? r.source, have = ready.filter(r => r[field] > 0 && r.id <= today).sort((a, b) => a.id < b.id ? -1 : 1), last = have.at(-1);
  if (!last || last.id < addDays(today, -6)) return { state: 'none' };
  const from = addDays(last.id, -rules.usualDays), log = field === 'hrv', on = log ? Math.log : x => x, off = log ? Math.exp : x => x;
  const base = have.filter(r => r.id < last.id && r.id >= from && src(r) === src(last)).map(r => on(r[field]));
  const out = { value: last[field], day: last.id, lastNight: last.id === today, have: base.length, need: rules.need, source: src(last) };
  if (base.length < rules.need) return { ...out, state: 'counting' };
  const m = mean(base), sd = Math.max(rules.floor[field], Math.sqrt(base.reduce((s, x) => s + (x - m) ** 2, 0) / (base.length - 1)));
  const low = off(m - rules.band * sd), high = off(m + rules.band * sd), side = last[field] < low ? 'below' : last[field] > high ? 'above' : null;
  return { ...out, state: side ? 'outside' : 'inside', side, usual: off(m), low, high };
}

function sleep(ready, today, rules) {
  const by = new Map(ready.map(r => [r.id, r.sleep])), week = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
  const month = ready.filter(r => r.sleep?.minutes && r.id <= today && r.id > addDays(today, -rules.usualDays)).map(r => r.sleep.minutes);
  const usual = month.length >= rules.need ? Math.round(mean(month)) : null;
  const nights = week.map(day => { const s = by.get(day), minutes = s?.minutes ?? null; return { day, minutes, start: s?.start ?? null, end: s?.end ?? null, short: usual !== null && minutes !== null && usual - minutes >= rules.short }; });
  const known = nights.filter(n => n.minutes !== null).map(n => n.minutes);
  return { nights, known: known.length, average: known.length ? Math.round(mean(known)) : null, usual, have: month.length, need: rules.need };
}
function bedtime(ready, today, rules) {
  const timed = ready.filter(r => r.sleep?.start && r.id <= today && r.id > addDays(today, -rules.usualDays));
  if (timed.length < 5) return { state: 'counting', have: timed.length, need: 5 };
  const usual = middleTime(timed.map(r => clock(r.sleep.start)));
  if (usual === null) return { state: 'counting', have: timed.length, need: 5 };
  const points = timed.filter(r => r.id > addDays(today, -7)).sort((a, b) => a.id < b.id ? -1 : 1).map(r => { const at = clock(r.sleep.start), off = turn(at - usual); return { day: r.id, at: hm(at), off, near: Math.abs(off) <= rules.bedtime }; });
  return { state: 'known', usual: hm(usual), limit: rules.bedtime, points, hit: points.filter(p => p.near).length, n: points.length };
}

/** When a map was played, as far as the record says: {from, to} in ms and fights in ms. Null when there is no way to know. */
export function mapTimes(m) {
  const from = Date.parse(m.clock?.start ?? m.at); if (Number.isNaN(from)) return null;
  const given = m.clock?.fights ?? (Array.isArray(m.fights) ? m.fights : []);
  const fights = given.map(f => Array.isArray(f) ? f : [f.start, f.end]).filter(([a, b]) => b > a).map(([a, b]) => ({ from: from + a * 1000, to: from + b * 1000 }));
  const heard = Object.values(m.lines || {}).flat().map(l => l.t).filter(Number.isFinite);
  const to = m.clock?.end ? Date.parse(m.clock.end) : m.minutes ? from + m.minutes * 60e3 : fights.length ? Math.max(...fights.map(f => f.to)) + 30e3 : heard.length ? from + (Math.max(...heard) + 60) * 1000 : NaN;
  return to > from && to - from < 2 * 36e5 ? { from, to, fights } : null;
}
/** Heart rate over the newest map that has some. A rise is 5 beats or more over the half minute before the fight. */
export function heartMap(beats, comms, rules = RULES) {
  const all = beats.flatMap(b => b.points);
  for (const m of [...comms].sort((a, b) => a.at < b.at ? 1 : -1)) {
    const t = mapTimes(m); if (!t) continue;
    const points = all.filter(([s]) => s * 1000 >= t.from && s * 1000 <= t.to).sort((a, b) => a[0] - b[0]).map(([s, bpm]) => [s - t.from / 1000, bpm]);
    if (points.length < 10 || points.at(-1)[0] - points[0][0] < (t.to - t.from) / 2000) continue;
    const between = (a, b) => points.filter(p => p[0] >= a && p[0] < b).map(p => p[1]);
    const fights = t.fights.map(f => {
      const start = (f.from - t.from) / 1000, end = (f.to - t.from) / 1000, before = between(start - 30, start), during = between(start, end + 5);
      return { start, end, rose: before.length > 1 && during.length > 1 ? Math.max(...during) - median(before) >= rules.rise : null };
    });
    const bpm = points.map(p => p[1]), told = fights.filter(f => f.rose !== null);
    return { id: m.id, map: m.map, at: m.at, seconds: (t.to - t.from) / 1000, points, low: Math.min(...bpm), high: Math.max(...bpm), fights, hit: told.filter(f => f.rose).length, n: told.length };
  }
  return null;
}

/** habit: {type:'bedtime'|'hours', target, since}. Nights done, and the run so far. A night with no data neither counts nor breaks the run. */
export function habitNights(ready, habit, today, rules = RULES) {
  if (!habit) return null;
  const nights = ready.filter(r => r.sleep && r.id > habit.since && r.id <= today && (habit.type !== 'bedtime' || r.sleep.start)).sort((a, b) => a.id < b.id ? -1 : 1)
    .map(r => ({ day: r.id, done: habit.type === 'bedtime' ? Math.abs(turn(clock(r.sleep.start) - habit.target)) <= rules.bedtime : r.sleep.minutes >= habit.target }));
  let run = 0, best = 0; for (const n of nights) { run = n.done ? run + 1 : 0; best = Math.max(best, run); }
  return { ...habit, nights, done: nights.filter(n => n.done).length, n: nights.length, run, best, goal: rules.run, finished: best >= rules.run };
}

/** The comms objective after short nights and after the others. Maps that were used to choose the objective are left out. */
export function sleepComms(ready, comms, today, rules = RULES) {
  const maps = comms.filter(m => m.at).sort((a, b) => a.at < b.at ? -1 : 1), job = maps.findLast(m => m.job)?.job;
  const slept = ready.filter(r => r.sleep?.minutes && r.id <= today).sort((a, b) => a.id < b.id ? -1 : 1);
  if (!job || slept.length < rules.need) return { state: 'none' };
  const usual = median(slept.map(r => r.sleep.minutes)), side = { short: { days: new Set(), hit: 0, n: 0 }, normal: { days: new Set(), hit: 0, n: 0 } };
  for (const m of maps) {
    const c = m.counts?.[job.id], at = Date.parse(m.at); if (m.picked || !c?.n) continue;
    // A map at half past midnight belongs to the sleep before it, not to the one still to come.
    const night = slept.findLast(r => { const woke = r.sleep.end ? Date.parse(r.sleep.end) : Date.parse(`${r.id}T06:00:00`); return woke <= at && at - woke < 20 * 36e5; });
    if (!night) continue;
    const s = usual - night.sleep.minutes >= rules.short ? side.short : side.normal;
    s.days.add(night.id); s.hit += c.hit; s.n += c.n;
  }
  const flat = s => ({ days: s.days.size, hit: s.hit, n: s.n }), short = flat(side.short), normal = flat(side.normal);
  return { state: Math.min(short.days, normal.days) >= rules.compare ? 'known' : 'counting', need: rules.compare, job: { id: job.id, title: job.title }, short, normal };
}

/** The whole panel. ready, beats and comms are the records in the player's store, today is 'YYYY-MM-DD'. */
export function summary({ ready = [], beats = [], comms = [], today, habit = null }) {
  const now = ready.filter(r => r.id <= today);
  return {
    state: now.length || beats.length ? 'known' : 'empty', today,
    sleep: sleep(now, today, RULES), bedtime: bedtime(now, today, RULES),
    resting: range(now, 'resting', today), hrv: range(now, 'hrv', today),
    heart: heartMap(beats, comms), habit: habitNights(now, habit, today), link: sleepComms(now, comms, today)
  };
}
