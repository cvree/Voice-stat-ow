// Turns a player's maps into what the page draws. No page in here, so it runs in tests.
// What counts as better is decided in ../coach/proof.js. This file only finds the lines behind its numbers.
import { MEASURES as ALL, median } from '../coach/measures.js';
import { NEED, progress } from '../coach/proof.js';

export const RECENT = 10; // The small plates count the last ten maps, the same maps their bars show.
const MIX = ['mixTrack', 'mixOrder', 'mixPlan'];
const sum = list => list.reduce((t, c) => ({ hit: t.hit + c.hit, n: t.n + c.n }), { hit: 0, n: 0 });
const countOf = (m, id) => m.counts[id] || { hit: 0, n: 0 };
export const inOrder = maps => [...maps].sort((a, b) => a.at < b.at ? -1 : a.at > b.at ? 1 : a.id < b.id ? -1 : 1);

/** Which maps are inside each of progress()'s counts. One map at a time gets a trace too small to change any answer, and the count it turns up in has that map. */
export function parts(maps, id) {
  const TRACE = 1e-9, real = progress(maps, id), out = { before: [], now: [], stick: [] };
  for (const m of maps) {
    const c = countOf(m, id);
    if (!c.n) continue;
    const marked = progress(maps.map(x => x === m ? { ...m, counts: { ...m.counts, [id]: { n: c.n, hit: c.hit + TRACE } } } : x), id);
    for (const k of Object.keys(out)) if (marked[k] && real[k] && Math.abs(marked[k].hit - real[k].hit - TRACE) < TRACE / 2) out[k].push(m);
  }
  return out;
}

/** Every chance behind a number, oldest first. A chance the file kept no words for is still a chance. */
export function chances(maps, id) {
  return maps.flatMap(m => {
    const c = countOf(m, id), at = { map: m.map, day: m.at, id: m.id }, lines = [];
    let hits = c.hit, misses = c.n - c.hit;
    for (const l of m.lines[id] || []) if (l.hit ? hits-- > 0 : misses-- > 0) lines.push({ ...l, ...at });
    const blank = (hit, n) => Array.from({ length: Math.max(0, n) }, () => ({ hit, fight: null, t: null, text: '', by: '', ...at }));
    return [...lines, ...blank(true, hits), ...blank(false, misses)];
  });
}

function objective(maps, id, job, current) {
  const p = progress(maps, id), inside = parts(maps, id), worked = maps.filter(m => m.job?.id === id);
  const kept = p.stick?.state;
  return {
    id, current, ...ALL[id], job: job.title, say: job.say, p,
    maps: { before: inside.before, now: inside.now, stick: inside.stick }, played: worked.length, hero: mostPlayed(worked),
    // What the season says about it in one word.
    mark: p.phase === 'start' ? 'start' : p.state !== 'improved' ? p.state : kept === 'held' ? 'stuck' : kept === 'lost' ? 'slipped' : 'improved'
  };
}

export function mostPlayed(maps) {
  const time = new Map();
  for (const m of maps) if (m.hero) time.set(m.hero, (time.get(m.hero) || 0) + 1);
  return [...time].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
}

function plate(maps, id) {
  const last = maps.slice(-RECENT), total = sum(last.map(m => countOf(m, id)));
  const seconds = ALL[id].times ? last.flatMap(m => m.times[ALL[id].times] || []) : [];
  return { id, ...ALL[id], ...total, maps: last, seconds: median(seconds), trend: last.map(m => { const c = countOf(m, id); return { map: m.map, ...c, share: c.n ? c.hit / c.n : null }; }) };
}

/** maps: clean records. Everything the page shows, or null when there is nothing yet. */
export function build(records) {
  const maps = inOrder(records);
  if (!maps.length) return null;
  const jobs = new Map(), now = maps.at(-1).job;
  // Last seen wins, so the words to say are the newest ones and the order is the order they were worked on.
  for (const m of maps) if (m.job && ALL[m.job.id]) { const first = jobs.get(m.job.id)?.first ?? m.at; jobs.set(m.job.id, { ...m.job, first }); }
  const objectives = [...jobs.values()].sort((a, b) => a.first < b.first ? -1 : 1).map(j => objective(maps, j.id, j, now?.id === j.id));
  const current = objectives.find(o => o.current) || null;
  // The proof is about the job they work on. While a new one is only starting it is the last one with a clear answer, better or worse.
  const past = objectives.filter(o => !o.current && o.p.phase !== 'start'), answered = past.filter(o => ['improved', 'worse'].includes(o.p.state)).at(-1) || past.at(-1);
  const shown = current && (current.p.phase !== 'start' || !answered) ? current : answered || objectives.at(-1) || null;
  // A time belongs on the plate of the thing it timed.
  const ids = Object.keys(ALL).filter(id => ALL[id].unit === 'count' && !MIX.includes(id)), withChances = list => [...list.filter(x => x.n), ...list.filter(x => !x.n)];
  const plates = ids.map(id => plate(maps, id));
  return {
    maps, hero: mostPlayed(maps), current, shown, objectives, need: NEED, recent: Math.min(RECENT, maps.length),
    comms: withChances(plates.filter(x => !x.log)), play: withChances(plates.filter(x => x.log)), mix: MIX.map(id => plate(maps, id)), setups: maps.flatMap(m => m.setups.map(s => ({ ...s, map: m.map, day: m.at })))
  };
}

const inTen = c => Math.round(10 * c.hit / c.n);
/** What the proof says, in the words on the page. */
export function verdictOf(o) {
  const { p } = o, more = n => `${n} more ${n === 1 ? 'chance' : 'chances'}`;
  if (p.phase === 'start') return { plate: 'Counting', title: 'Your starting number', text: `${p.before.n >= NEED ? 'A few more maps' : `About ${more(p.need)}`} and it is set. Then it is you against you.` };
  const was = inTen(p.before), is = p.now.n ? inTen(p.now) : null, change = is === was ? `About ${is} in 10, the same as before.` : `About ${is} in 10 now. It was ${was} in 10.`;
  if (p.state === 'counting') return { plate: 'Counting', title: p.now.n ? 'Keep going' : 'Now try it', text: `${p.now.n >= NEED ? 'A few more maps' : `About ${more(p.need)}`} until there is an answer. A few good fights are not proof.` };
  if (p.state === 'improved') {
    const s = p.stick, next = !s ? 'Next check: does it stick while you work on something else?'
      : s.state === 'held' ? `It stuck. You worked on something else and still did it ${s.hit} times out of ${s.n}.`
      : s.state === 'lost' ? 'It slipped once you worked on something else. That is normal. Come back to it.'
      : s.state === 'unclear' ? 'Too close to say if it stuck.'
      : s.n ? `Does it stick? ${s.hit} of ${s.n} since you moved on. ${s.need || p.need} more to know.` : 'Next check: does it stick while you work on something else?';
    return { plate: 'Improved', title: s?.state === 'held' ? 'It stuck' : 'It is working', text: change, next };
  }
  if (p.state === 'worse') return { plate: 'Worse', title: 'This one went down', text: change, next: 'That can happen. Look at the misses, then try the words again.' };
  return { plate: 'No clear change', title: 'Not there yet', text: change, next: p.need ? `Too close to call. Checked again after ${more(p.need)}.` : 'Too close to call after a long try. Something else may help you more.' };
}
