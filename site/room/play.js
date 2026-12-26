// Everything the page plays, asks and counts, kept apart from the drawing so it can be tested.
import { heroAt } from './log.js';

const RESPAWN = 10;

// One fight as a list of things that happen, in order: lines, kills and ults.
export function fightScript(R, log, number) {
  const fight = R.fights.find(f => f.number === number), plan = R.plans.find(p => p.fight === number);
  const setup = R.calls.filter(c => plan.setup.includes(c.id) || c.skipped && (c.planFor ? c.planFor === number : c.fight === number && c.phase === 'setup'));
  const from = Math.max(fight.setupStart, Math.min(setup[0]?.start ?? Infinity, fight.start - 8) - 1), to = fight.end + 10;
  const later = R.calls.filter(c => c.start >= fight.start - 1 && c.start <= to && c.planFor !== number + 1 && c.fight === number && !setup.includes(c));
  const items = [...setup, ...later].map(call => ({ kind: 'say', at: call.start, end: call.end, call }));
  for (const e of log.events) {
    if (e.at < from || e.at > to) continue;
    if (e.type === 'kill' && e.at > fight.setupStart) items.push({ kind: 'kill', at: e.at, end: e.at, hero: e.victim.hero, player: e.victim.player, ours: e.victim.team === R.team, by: e.team === e.victim.team ? null : e.hero, killer: e.player, first: e === fight.kills[0] });
    if (e.type === 'ultimate_start' && !e.copied) items.push({ kind: 'ult', at: e.at, end: e.at, hero: e.hero, player: e.player, ours: e.team === R.team });
  }
  items.sort((a, b) => a.at - b.at);
  return { fight, plan, from, to, items };
}

// Playback skips dead air: every line gets time to be read, and long silences shrink.
// With the players' voices loaded, a line lasts as long as it was spoken.
export function pace({ items, from, to }, voice = false) {
  const stops = [{ p: 0, at: from }];
  const add = (at, hold) => { const last = stops[stops.length - 1]; stops.push({ p: last.p + Math.max(hold, Math.min((at - last.at) / 3, 1.2)), at: Math.max(at, last.at) }); };
  let hold = .3;
  for (const it of items) {
    add(it.at, hold);
    hold = it.kind === 'say' ? voice ? it.end - it.at + .3 : Math.min(2, .5 + it.call.text.split(/\s+/).length * .14) : it.kind === 'ult' ? 1.1 : .6;
  }
  add(to, hold + .4);
  const length = stops[stops.length - 1].p;
  return {
    length,
    shown: p => items.filter((_, i) => stops[i + 1].p <= p).length,
    startOf: i => stops[i + 1].p,
    at(p) {
      const i = stops.findIndex(s => s.p > p);
      if (i < 0) return to;
      const a = stops[i - 1] || stops[0], b = stops[i];
      return b.p === a.p ? b.at : a.at + (b.at - a.at) * (p - a.p) / (b.p - a.p);
    }
  };
}

const lives = new WeakMap();
const livesOf = log => lives.get(log) || lives.set(log, log.events.filter(e => e.type === 'kill' || e.type === 'mercy_rez')).get(log);

// All ten players at one moment: hero, ult charge, and whether they are down.
export function board(R, log, charge, at) {
  const t = log.clock.toGame(at);
  return log.players.map(p => {
    const s = charge.at(p.name, t);
    const died = livesOf(log).findLast(e => e.type === 'kill' && e.victim.player === p.name && e.at <= at);
    const saved = died && livesOf(log).some(e => e.type === 'mercy_rez' && e.victim.player === p.name && e.at > died.at && e.at <= at);
    return {
      player: p.name, ours: p.team === R.team, hero: heroAt(log, p.name, at) || p.heroes[0]?.hero || '?',
      pct: s?.active ? 0 : s?.pct == null ? null : Math.round(s.pct), up: Boolean(s?.ready), active: Boolean(s?.active),
      rough: s?.basis === 'estimated' || s?.basis === 'time only', down: Boolean(died && !saved && at - died.at < RESPAWN), wait: died ? Math.ceil(RESPAWN - (at - died.at)) : 0
    };
  });
}

// Rounds for the guessing game: the hardest % calls first, then put back in match order.
export function rounds(R, most = 5) {
  return R.ults.claims.filter(c => c.side === 'theirs' && c.state === 'percent' && c.truth != null && c.basis === 'rebuilt')
    .sort((a, b) => Math.abs(b.miss) - Math.abs(a.miss)).slice(0, most).sort((a, b) => a.at - b.at)
    .map(c => {
      const last = R.ults.uses.findLast(u => u.player === c.player && u.at < c.at);
      return { ...c, last: last ? c.at - last.at : null, fights: R.fights.filter(f => f.start < c.at && f.end > (last?.at ?? 0)).length };
    });
}

export const KINDS = [
  ['fight', 'Targets and go calls', ['target', 'engage']], ['theirs', 'Their ults', ['ult track']], ['ours', 'Our ults and plans', ['ult plan', 'ult status']],
  ['safe', 'Reset and peel', ['reset', 'peel']], ['info', 'Info', ['cooldown', 'info', 'status']], ['yes', 'Yes, got it', ['confirm']], ['other', 'Everything else', []]
];
const kindOf = c => (KINDS.find(k => k[2].some(t => c.tags.has(t))) || KINDS[KINDS.length - 1])[0];
// Each line counts once, under the first kind that fits, so the shares add up to 100%.
export function breakdown(calls) {
  const live = calls.filter(c => !c.skipped);
  return KINDS.map(([id, label]) => { const n = live.filter(c => kindOf(c) === id).length; return { id, label, n, share: live.length ? n / live.length : 0 }; });
}

// One thing each player did more than anyone else. No player gets a bad one.
export function awards(R) {
  const names = R.comms.people.map(p => p.who), out = {};
  const count = list => Object.fromEntries(names.map(n => [n, list.filter(x => x === n).length]));
  const mix = tag => Object.fromEntries(R.comms.people.map(p => [p.who, p.mix[tag] || 0]));
  const worked = kind => count(R.results.filter(r => r.kind === kind && r.worked).map(r => r.who));
  const many = (n, one, more) => `${n} ${n === 1 ? one : more}`;
  const list = [
    ['Plan caller', count(R.plans.map(p => p.caller)), n => `Started ${many(n, 'fight plan', 'fight plans')}`],
    ['Ult tracker', Object.fromEntries(R.ults.trackers.map(t => [t.who, t.right])), n => `Got ${many(n, 'enemy ult call', 'enemy ult calls')} right`],
    ['Finisher', worked('target'), n => `${many(n, 'target', 'targets')} died when called`],
    ['Go button', worked('engage'), n => `${many(n, 'go call', 'go calls')} got the next kill`],
    ['Life saver', worked('reset'), n => `${many(n, 'reset', 'resets')} saved the rest`],
    ['Team player', mix('confirm'), n => `Said yes ${many(n, 'time', 'times')}`],
    ['Open book', mix('ult status'), n => `Shared our ults ${many(n, 'time', 'times')}`],
    ['Scout', mix('info'), n => `Gave info ${many(n, 'time', 'times')}`]
  ];
  for (const [title, by, line] of list) {
    const best = names.filter(n => !out[n] && by[n] > 0 && by[n] === Math.max(...names.map(m => by[m] || 0)))[0];
    if (best) out[best] = { title, line: line(by[best]) };
  }
  // Everyone else gets the open title they did the most for.
  for (const n of names) if (!out[n]) {
    const taken = new Set(Object.values(out).map(o => o.title)), [title, by, line] = list.filter(a => !taken.has(a[0]) && a[1][n] > 0).sort((a, b) => b[1][n] - a[1][n])[0] || [];
    if (title) out[n] = { title, line: line(by[n]) };
  }
  for (const p of R.comms.people) out[p.who] ??= { title: 'In the call', line: many(p.calls, 'line', 'lines') };
  return out;
}
