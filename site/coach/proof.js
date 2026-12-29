// Did it get better, or was it a few lucky fights? Pure maths on counts of chances and hits, the same answer every time.
//
// Before and now are compared with Newcombe's interval for the difference of two shares (Wilson limits on each side).
// Chances of one evening share the same opponent and mood, so they are worth less than separate ones. The spread between evenings
// says how much less, and the counts are shrunk by that before the interval is made. Few evenings also widen it (Student's t).
import { MEASURES } from './measures.js';

export const NEED = 40;
export const EVENINGS = 4; // On each side. Forty chances from one evening are one opponent, not proof.
// Between looks nothing is decided, so nobody waits for a lucky map: the answer is checked at 40, 80 and 120 new chances.
export const LOOKS = [1, 2, 3];
const BREAK = 4 * 36e5; // Maps less than four hours apart are one evening, also when the bot was started twice.
const WIDER = 1.1; // Chances are never treated as fully separate, even when a few evenings happen to look alike.
const UNKNOWN = 1.5; // Used when nobody says which maps the chances came from.
const Z = 1.96; // Before the widening for few evenings. tests/proof.test.mjs plays all three looks out: under 5% false Improved.
const PICK = { maps: 11, chances: 10 }; // How far back the coach looks when it picks a job: this map and ten before it.
const OTHER_HEROES = .4; // When more than this share of the chances moved to other heroes, it may be the hero that changed.

const sum = list => list.reduce((t, c) => ({ hit: t.hit + c.hit, n: t.n + c.n }), { hit: 0, n: 0 });
const some = list => list.filter(c => c?.n > 0);
const evenings = list => new Set(some(list).map(c => c.evening)).size;
const student = df => Z + (Z ** 3 + Z) / (4 * df) + (5 * Z ** 5 + 16 * Z ** 3 + 3 * Z) / (96 * df * df) + (3 * Z ** 7 + 19 * Z ** 5 + 17 * Z ** 3 - 15 * Z) / (384 * df ** 3);

function wilson(p, n, z) {
  const mid = p + z * z / (2 * n), half = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)), all = 1 + z * z / n;
  return [(mid - half) / all, (mid + half) / all];
}
// How many times wider the spread between evenings is than separate chances would give.
function spread(sides) {
  let seen = 0, plain = 0;
  for (const { maps, hit, n } of sides) {
    const p = hit / n, nights = new Map(), m = evenings(maps);
    for (const c of maps) nights.set(c.evening, (nights.get(c.evening) || 0) + c.hit - p * c.n);
    seen += m / (m - 1) * [...nights.values()].reduce((t, off) => t + off * off, 0) / (n * n);
    plain += p * (1 - p) / n;
  }
  return plain ? Math.max(WIDER, seen / plain) : WIDER;
}
// The share of chances that would have to change hero to make both sides alike.
function moved(a, b) {
  const part = side => { const out = new Map(); for (const c of side.maps) out.set(c.hero ?? '', (out.get(c.hero ?? '') || 0) + c.n / side.n); return out; };
  const x = part(a), y = part(b);
  return [...new Set([...x.keys(), ...y.keys()])].reduce((t, h) => t + Math.abs((x.get(h) || 0) - (y.get(h) || 0)), 0) / 2;
}
// Planning only the easy fights lifts the share without one more good plan. So hits in every fight they were there for have to move
// too, at least half as much as the share says. Without the number of fights nobody can tell, and the share stands.
function backed(a, b) {
  const per = s => { const f = s.maps.reduce((t, c) => t + (c.fights || 0), 0); return f ? s.hit / f : null; }, was = per(a), is = per(b);
  if (was === null || is === null) return true;
  const p = a.hit / a.n, q = b.hit / b.n;
  return q > p ? is >= was * (1 + (p ? (q / p - 1) / 2 : 0)) && is > was : is <= was * (1 + q / p) / 2;
}

/**
 * before, now: { hit, n, maps?: [{ hit, n, evening?, hero?, fights? }] }. With maps, the spread between evenings is measured instead of assumed.
 * better: 'less' when fewer hits is the aim. yours: the player decides how many chances there are.
 * low and high: the change in share from before to now, so .1 to .5 means 10 to 50 more in every 100.
 * why: what held a clear difference back. 'heroes': mostly other heroes now. 'fewer': only the number of chances changed.
 */
export function verdict(before, now, { better = 'more', yours = false } = {}) {
  const show = c => ({ hit: c.hit, n: c.n, share: c.n ? c.hit / c.n : null });
  const [a, b] = [before, now].map(c => ({ ...c, maps: c.maps && some(c.maps).map((m, i) => ({ ...m, evening: m.evening ?? i })) }));
  const known = Boolean(a.maps && b.maps), nights = known ? [evenings(a.maps), evenings(b.maps)] : [EVENINGS, EVENINGS];
  const need = Math.max(NEED - a.n, 0) + Math.max(NEED - b.n, 0), needEvenings = nights.reduce((t, n) => t + Math.max(0, EVENINGS - n), 0);
  const out = { need, needEvenings, before: show(a), now: show(b), low: null, high: null, why: null };
  if (need || needEvenings) return { state: 'counting', ...out };
  const p = a.hit / a.n, q = b.hit / b.n, wide = known ? spread([a, b]) : UNKNOWN;
  const z = known ? student(nights[0] + nights[1] - 2) : Z;
  const [l1, u1] = wilson(p, a.n / wide, z), [l2, u2] = wilson(q, b.n / wide, z), d = q - p;
  const low = d - Math.hypot(q - l2, u1 - p), high = d + Math.hypot(u2 - q, p - l1), clear = low > 0 || high < 0;
  const why = !clear || !known ? null : moved(a, b) > OTHER_HEROES ? 'heroes' : yours && !backed(a, b) ? 'fewer' : null;
  return { state: !clear || why ? 'same' : (d > 0) === (better !== 'less') ? 'improved' : 'worse', ...out, low, high, why };
}

// Maps from the front of a list until there are enough chances from enough evenings. whole: finish the evening it ends in.
function take(list, chances, nights = EVENINGS, whole = false) {
  let n = 0, i = 0; const seen = new Set(), full = () => n >= chances && seen.size >= nights;
  while (i < list.length && (!full() || whole && seen.has(list[i].evening))) { if (list[i].n) { n += list[i].n; seen.add(list[i].evening); } i++; }
  return { part: list.slice(0, i), rest: list.slice(i), full: full() };
}
function inOrder(maps, measureId) {
  const list = [...new Map(maps.map(m => [m.id, m])).values()].sort((a, b) => a.at < b.at ? -1 : a.at > b.at ? 1 : a.id < b.id ? -1 : 1);
  let evening = 0;
  return list.map((m, i) => {
    if (i && !(Date.parse(m.at) - Date.parse(list[i - 1].at) < BREAK)) evening++;
    return { id: m.id, n: 0, hit: 0, ...m.counts?.[measureId], evening, hero: m.hero ?? null, fights: m.fights || 0, job: m.job?.id, picked: m.picked };
  });
}

/**
 * maps: this player's comms records. measureId: the objective.
 * before: about 40 chances from evenings the coach had not used to pick this job. A job is picked because a few fights went badly,
 *   and those would look better next time by luck alone. If there are not enough older ones, the first evenings after it are used,
 *   so the starting number can only be too good, never too bad.
 * now: everything after that until the answer is clear, also when the coach has moved on to another job.
 * need and needEvenings: chances and evenings still missing until the next answer. need stays 1 while only evenings are missing.
 * maps: the ids of the maps with chances in each of the three counts, oldest first.
 * stick: chances after the answer was Improved and the coach moved on. held: still clearly better than before. lost: clearly worse than it was.
 */
export function progress(maps, measureId) {
  const { better = 'more', yours = false } = MEASURES[measureId] || {}, rules = { better: better || 'more', yours };
  const list = inOrder(maps, measureId);
  // Where the job began. When the evening it was picked on was deleted, that is the first map that still has it.
  const held = list.findLastIndex(m => m.job === measureId), run = held < 0 ? -1 : list.slice(0, held).findLastIndex(m => m.job !== measureId) + 1;
  const pick = Math.max(run, list.findLastIndex(m => m.picked && m.job === measureId));
  let first = null;
  if (pick >= 0) {
    // The same window the coach picked from: ten chances, or eleven maps. Its evenings go too: they were bad ones, all of them.
    let start = pick, n = 0;
    while (start >= 0 && pick - start < PICK.maps && n < PICK.chances) n += list[start--].n;
    const older = take(list.filter((m, i) => i <= start && m.evening !== list[start + 1].evening).reverse(), NEED), fresh = list.filter((m, i) => i > pick && m.evening !== list[pick].evening);
    first = older.full ? { ...older, rest: fresh } : take([...older.part, ...fresh], NEED, EVENINGS, true);
  } else first = take(list, NEED, EVENINGS, true);
  const before = sum(first.part), short = l => Math.max(0, EVENINGS - evenings(l));
  const ids = l => list.filter(m => m.n && l.includes(m)).map(m => m.id);
  const out = ({ maps, ...more } = {}) => ({ phase: 'start', before, now: { hit: 0, n: 0 }, stick: null, need: Math.max(1, NEED - before.n), needEvenings: short(first.part), state: 'counting', low: null, high: null, why: null, maps: { before: ids(first.part), now: [], stick: [], ...maps }, ...more });
  if (!first.full) return out();
  let now = [], rest = first.rest, last = null, at = 0, full = true;
  for (const look of LOOKS) {
    const next = take([...now, ...rest], look * NEED);
    now = next.part; rest = next.rest; at = look; full = next.full;
    if (!full) break;
    last = verdict({ ...before, maps: first.part }, { ...sum(now), maps: now }, rules);
    if (last.state !== 'same') break;
  }
  const done = last && last.state !== 'same', total = sum(now), state = last?.state || 'counting';
  const shown = { now: total, state, low: last?.low ?? null, high: last?.high ?? null, why: last?.why ?? null, maps: { now: ids(now) } };
  if (!done) return out({ phase: 'coach', ...shown, need: full ? 0 : Math.max(1, at * NEED - total.n), needEvenings: full ? 0 : short(now) });
  const moved = pick < 0 ? -1 : list.findIndex((m, i) => i > pick && m.job !== measureId);
  if (state !== 'improved' || moved < 0) return out({ phase: 'coach', ...shown, need: 0, needEvenings: 0 });
  // The map that finished the job was still played with it in mind.
  const later = take(list.slice(Math.max(moved + 1, list.length - rest.length)), NEED), kept = sum(later.part);
  const again = verdict({ ...before, maps: first.part }, { ...kept, maps: later.part }, rules), drop = verdict({ ...total, maps: now }, { ...kept, maps: later.part }, rules);
  return out({ phase: 'stick', ...shown, maps: { ...shown.maps, stick: ids(later.part) }, need: later.full ? 0 : Math.max(1, NEED - kept.n), needEvenings: later.full ? 0 : short(later.part), stick: { ...kept, state: !later.full ? 'counting' : drop.state === 'worse' ? 'lost' : again.state === 'improved' ? 'held' : 'unclear' } });
}
