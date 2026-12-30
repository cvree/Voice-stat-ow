// Counts for one player on one map. Fixed rules, no language model: the same map always gives the same counts.
// Every measure is a number of fair chances and how often it happened, with the lines behind it. No chance means no count, never a zero.
// The rules for what a chance is live in coach.js, so the coach and the player page can never disagree.
import { FACTORS } from '../room/factors.js';
import { RULES as COACH, JOBS, listen } from './coach.js';

export const RULES = { again: 15, breath: 3, opening: 5, talkedOver: .5, soon: 60, justUp: 3 };

const count = (title, does, chance, more = {}) => ({ title, does, chance, unit: 'count', better: 'more', log: false, ...more });
// yours: the player decides how many chances there are, so saying less can never pass for getting better (see proof.js).
// hit is "it happened". With better: 'less' fewer is the aim, with better: null it is only a description.
// times: the list in record.times behind it, in seconds. job: the coach can hand it out as an objective.
export const MEASURES = {
  plan: count('Was your plan complete?', 'Three of the four parts were said before it started.', 'A fight you were the main caller for', { yours: true }),
  when: count('Did you say what to wait for?', 'You named the moment to go.', 'A fight you made a plan for', { job: true, yours: true }),
  where: count('Did you say where?', 'You named the place.', 'A fight you made a plan for', { job: true, yours: true }),
  if: count('Did you say plan B?', 'You said what to do if it goes wrong.', 'A fight you made a plan for', { job: true, yours: true }),
  lead: count('Did you add to the plan?', 'You said what, when, where or what if.', 'Every fight you were there for', { job: true }),
  speak: count('Did you say one useful line?', 'You said something the team could use before it started.', 'Every fight you were there for', { job: true }),
  prompt: count('Did you ask for a plan?', 'You asked, or made the call yourself.', 'A fight with no plan from a teammate', { job: true }),
  warn: count('Did you warn them?', 'The warning came 3 seconds early.', 'A fight you started, or used your ult in', { job: true, yours: true }),
  next: count('Did you call the next one?', 'You had a new plan after a lost fight.', 'A lost fight, when no teammate planned first', { times: 'next' }),
  nextTime: count('How fast was the next plan?', 'From the lost fight to your new plan.', 'A new plan after a lost fight', { unit: 'seconds', better: 'less', times: 'next' }),
  answered: count('Did they answer you?', 'A teammate answered your plan within 8 seconds, or did it.', 'A plan you called', { yours: true }),
  answer: count('Did you answer?', 'Calls that named you, answered within 8 seconds.', 'A plan with your name, hero or ult in it', { job: true, times: 'answer' }),
  answerTime: count('How fast did you answer?', 'From the call to your answer.', 'A call you answered out loud', { unit: 'seconds', better: 'less', times: 'answer' }),
  happened: count('Did your call happen?', 'The ult you named was used, or the target died.', 'A call that named an ult or a target', { log: true, yours: true }),
  repeats: count('Did you repeat yourself?', 'The same call again within 15 seconds, before anyone answered.', 'Every call you made', { better: 'less', yours: true }),
  over: count('Did you talk over the caller?', 'You started talking while the caller was, as the fight began.', 'A fight a teammate called as it began', { better: 'less', times: 'over' }),
  mixTrack: count('Tracking ults', 'Calls about who has an ult.', 'Every call you made', { better: null }),
  mixOrder: count('Ordering ults', 'Calls about which ult to use or keep.', 'Every call you made', { better: null }),
  mixPlan: count('Fight plans', 'Calls with what, when, where or what if.', 'Every call you made', { better: null }),
  own: count('Did you say your ult was up?', 'You told the team.', 'A fight you had your ult for', { log: true, job: true }),
  sum: count('Did you sum up their ults?', 'You said what they used or still have.', 'The end of a fight', { job: true }),
  track: count('Were you right about their ults?', 'You were right, or close.', 'A call about one of their ults', { log: true, yours: true }),
  first: count('Did you die first?', 'You were the first death of the fight.', 'A fight where someone died and you were there', { log: true, better: 'less' }),
  trade: count('Were you traded?', 'A teammate got a kill within 5 seconds.', 'Each time you died to them', { log: true }),
  held: count('Did you die with your ult?', 'It was up and not used.', 'Each time you died', { log: true, better: 'less' })
};
// The coach calls two different things "track". Here the job is sum, and track is how close the calls were.
export const measureOf = job => job === 'track' ? 'sum' : job;
export const jobOf = id => id === 'sum' ? 'track' : id;

export const median = list => { if (!list?.length) return null; const s = [...list].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const tenth = x => Math.round(x * 10) / 10;

// What a call is about, so that the same one said again is recognised.
const about = c => [...c.read.targets.map(h => `kill ${h}`), ...c.read.ults.map(u => `${u.intent} ${u.hero}`), ...c.read.claims.map(x => `${x.side} ${x.hero} ${x.state} ${x.value ?? ''}`), ...(c.read.tags.has('reset') ? ['reset'] : [])];

/** Takes what listen() takes, and full: true when everyone on the call was recorded. Returns [{ voice, hero, fights, counts, times, lines, setups }], one for each voice. */
export function measure(input) {
  const { game, R, calls, fights, played, loop, setups, back } = listen(input), zero = input.span?.from || 0;
  const real = calls.filter(c => !c.joke), kills = game ? fights.flatMap(f => f.kills.map(k => ({ ...k, fight: f }))) : [];
  // A teammate who is not recorded may well have answered. Then nobody is told that no one did. The log lists the team.
  // Without it, someone has to say that everybody was recorded.
  const unheard = !game ? !input.full : game.log.players.some(x => x.team === game.team && !played.some(p => p.player === x.name));
  return played.map(p => {
    const counts = {}, times = {}, lines = {}, mine = real.filter(c => c.voice === p.voice), here = fights.filter(f => !p.away.includes(f.number));
    const words = c => c ? { t: tenth(Math.max(0, back(c.start) - zero)), text: c.text, by: c.voice } : { t: null, text: null, by: null };
    // to: the teammate's call this was an answer to. note: what the log shows, when there is no line to quote.
    const add = (id, fight, hit, call, { to = null, note = null, at = null } = {}) => {
      const c = counts[id] ??= { n: 0, hit: 0 };
      c.n++; if (hit) c.hit++;
      // Measures of every call would copy the whole transcript, so those keep only what was found.
      if (hit || !/^(?:mix|repeats)/.test(id)) (lines[id] ??= []).push({ hit: Boolean(hit), fight, ...words(call), ...(at !== null && !call && { t: tenth(Math.max(0, back(at) - zero)) }), ...(to && to !== call && { to: words(to) }), ...(note && { note }) });
    };
    const time = (id, seconds) => (times[id] ??= []).push(tenth(seconds));

    for (const key of Object.keys(JOBS)) for (const c of p.chances[key]) {
      add(measureOf(key), c.fight, c.hit, c.call, c);
      if (key === 'answer' && c.after !== undefined) time('answer', c.after);
    }

    here.forEach(f => {
      const i = fights.indexOf(f), last = fights[i - 1], led = f.setup.filter(c => c.voice === p.voice && c.fight.parts.length);
      // The one who said most of it is the caller. A "copy, on my call" to someone else's plan is an answer, not a plan of your own.
      const parts = voice => new Set(f.setup.filter(c => c.voice === voice && !(c.ack && f.setup.some(o => o.voice !== voice && o.fight.parts.length && o.start < c.start && c.start - o.end <= COACH.answer))).flatMap(c => c.fight.parts)).size;
      const own = parts(p.voice);
      if (own && played.every(o => parts(o.voice) <= own)) add('plan', f.number, f.count >= 3, [...led].sort((a, b) => b.fight.parts.length - a.fight.parts.length || a.start - b.start)[0]);
      if (last?.won === false && !unheard) {
        const early = f.setup.filter(c => c.fight.parts.length && c.start <= f.start - COACH.early), first = early[0];
        // A teammate got there first: there was nothing left to do. Nobody did: only those who call at all are asked.
        if (first?.voice === p.voice) {
          add('next', f.number, true, first);
          if (first.start - last.end <= RULES.soon && (!game || last.round === f.round)) time('next', Math.max(0, first.start - last.end));
        } else if (!first && fights.some(x => x.setup.some(c => c.voice === p.voice && c.fight.parts.length))) add('next', f.number, false, null, { at: last.end });
      }
      const caller = f.lead?.voice, opening = calls.filter(c => c.start < f.start + RULES.opening && c.end > f.start);
      const theirs = opening.filter(c => c.voice === caller);
      if (caller && caller !== p.voice && theirs.length) {
        // Someone who was already talking is not talking over anyone, and "blade!" or "help" may always cut in.
        const cut = mine.filter(c => opening.includes(c) && !c.read.tags.has('ult react') && !c.read.tags.has('peel')).map(c => ({ c, long: theirs.filter(t => t.start < c.start).reduce((s, t) => s + Math.max(0, Math.min(c.end, t.end, f.start + RULES.opening) - Math.max(c.start, f.start)), 0) })).sort((a, b) => b.long - a.long);
        const long = cut.reduce((s, x) => s + x.long, 0);
        add('over', f.number, long >= RULES.talkedOver, cut[0]?.long ? cut[0].c : null, { to: theirs[0], at: f.start });
        time('over', long);
      }
    });

    for (const l of loop) if (l.voice === p.voice && !unheard) {
      const f = fights.find(f => f.number === l.fight);
      // A whole plan of their own may be a different plan, and a bare "copy" after two callers belongs to the last one.
      // When that is all there is, nobody can tell, so there is no count.
      const rival = (x, before) => ![p.voice, before?.voice].includes(x.voice) && !x.ack && x.fight.parts.length > 1 && x.start > l.plan.start && (!before || x.start < before.start);
      const clear = l.replies.find(x => !rival(x) && (x.fight.parts.length || !real.some(o => rival(o, x)))), did = l.by && l.by.did !== 'answered it';
      if (l.replies.length && !clear && !did || l.how === 'none' && l.plans.every(c => f.start - c.end < COACH.noTime)) continue;
      add('answered', l.fight, l.how !== 'none', l.plan, { to: clear || null, note: !clear && did ? l.by.did : null });
    }

    const said = [];
    for (const c of mine) {
      const things = about(c), any = things.length || c.read.tags.size || c.fight.parts.length;
      if (!any) continue;
      if (things.length) {
        const before = said.findLast(o => c.start - o.c.end <= RULES.again && o.things.some(t => things.includes(t)));
        // Two halves of one breath are one call. So are words said again after someone answered.
        const heard = before && real.some(o => o.voice !== p.voice && o.start >= before.c.start && o.start < c.start && (o.ack || o.fight.commit || about(o).some(t => things.includes(t))));
        add('repeats', c.fight0 ?? null, before && c.start - before.c.end > RULES.breath && !heard, c);
        said.push({ c, things });
      }
      const tags = c.read.tags;
      add('mixTrack', c.fight0 ?? null, tags.has('ult track') || tags.has('ult status'), c);
      add('mixOrder', c.fight0 ?? null, c.read.ults.length, c);
      add('mixPlan', c.fight0 ?? null, c.fight.parts.length, c);
    }

    if (game && p.player) {
      const number = new Set(fights.map(f => f.number)), of = id => mine.find(c => c.id === id);
      for (const plan of R.plans) if (number.has(plan.fight)) for (const j of plan.jobs) {
        const c = of(j.call), f = fights.find(f => f.number === plan.fight);
        // Holding an ult, or an answer to something they never used, has nothing to happen. "If" is a plan B.
        if (!c || j.kind === 'hold' || j.done === null || c.fight.if) continue;
        add('happened', plan.fight, j.kind === 'target' ? f.kills.some(k => k.team === game.team && k.victim.hero === c.read.targets[0]) : j.done, c, { note: j.kind === 'target' ? null : j.note });
      }
      for (const r of R.results) if (r.kind === 'target' && of(r.call)) add('happened', of(r.call).fight0 ?? null, r.worked, of(r.call), { note: r.note });
      for (const x of R.ults.claims) if (x.side === 'theirs' && x.verdict !== 'unsure' && of(x.call)) add('track', of(x.call).fight0 ?? null, x.verdict !== 'wrong', of(x.call), { note: x.note });
      for (const f of here) if (f.kills.length) add('first', f.number, f.kills[0].victim.player === p.player, null, { at: f.kills[0].at });
      for (const k of kills) if (k.victim.player === p.player) {
        if (k.team !== k.victim.team) add('trade', k.fight.number, k.fight.kills.some(o => o.team === game.team && o.victim.team !== game.team && o.at >= k.at && o.at - k.at <= FACTORS.trade), null, { at: k.at });
        const s = game.charge.at(p.player, k.t);
        // It came up as they fell: there was no time to use it.
        if (s && !(s.ready && k.t - s.cycle.ready < RULES.justUp)) add('held', k.fight.number, s.ready, null, { at: k.at });
      }
    }
    return { voice: p.voice, hero: p.hero, fights: here.length, counts, times, lines, setups: setups.filter(s => s.voice === p.voice).map(s => ({ fight: s.fight, text: s.text })) };
  });
}

/** One map as the player page keeps it. me: the name this player's own lines carry in `by`, which can change from map to map. at and end: when the map began and ended, as ISO times. clock puts the fights on the real time of day,
 * so a heart rate or an eye recording can be laid beside them. report: the coach's debrief of the same map. The words behind a job are the coach's own. */
export function records(input, { id, at, end = null, report }) {
  const zero = input.span?.from || 0, since = t => tenth(Math.max(0, t - zero));
  const clock = Date.parse(at) < Date.parse(end) ? { start: at, end, fights: report.fights.map(f => [since(f.from), since(f.to)]) } : null;
  return measure(input).map(({ voice, ...m }) => {
    const job = report.players.find(p => p.voice === voice)?.job;
    return { voice, record: { id, at, clock, me: voice, map: report.map, hero: m.hero, fights: m.fights, job: job ? { id: measureOf(job.key), title: job.title, say: job.say } : null, picked: Boolean(job && !job.kept), counts: m.counts, times: m.times, lines: m.lines, setups: m.setups } };
  });
}
export const playerFile = (player, maps, made = new Date().toISOString()) => ({ format: 'voice-stat-player', version: 1, player, made, maps });
