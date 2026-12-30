// Win chance in a fight, and how a team compares with real scrims. Everything here is worked out from the ScrimTime log.
// The weights and the comparison numbers in model.js were learned with this same file (tools/odds.mjs), so a team is
// always measured the way the real scrims were.
export const RULES = { lookback: 12, quiet: 15, recent: 8, trade: 5, cash: 6, gone: 2, back: 10 };

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

/* ---------- What the chance is made from ---------- */
// A state is one second of a fight, for the two teams in order: lost (deaths so far this fight, net of rezzes, even if the
// player is back), ups (living players with their ult ready), hot (ults started in the last 8 seconds) and quiet (seconds since the last death).
export const PAIRS = [[0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [1, 2], [1, 3], [1, 4], [1, 5], [2, 3], [2, 4], [2, 5], [3, 4], [3, 5], [4, 5]];
export const SIZE = PAIRS.length + 6;

// Swapping the two teams flips every sign, so one team's chance is always 100 minus the other's.
export function features({ lost, ups, hot = [0, 0], quiet = 0 }) {
  const x = new Array(SIZE).fill(0), a = clamp(lost[0], 0, 5), b = clamp(lost[1], 0, 5), n = PAIRS.length;
  const lead = Math.sign(b - a), gap = Math.abs(b - a), q = clamp(quiet, 0, RULES.quiet) / RULES.quiet;
  if (lead) {
    x[PAIRS.findIndex(([i, j]) => i === Math.min(a, b) && j === Math.max(a, b))] = lead;
    x[n + Math.min(gap, 3) - 1] = lead * q;
  }
  const edge = clamp(ups[0] - ups[1], -4, 4);
  x[n + 3] = lead ? 0 : edge; x[n + 4] = lead ? edge : 0;
  x[n + 5] = clamp(hot[0] - hot[1], -3, 3);
  return x;
}
export const chance = (state, w) => 1 / (1 + Math.exp(-features(state).reduce((sum, v, i) => sum + v * w[i], 0)));

/* ---------- Reading a log ---------- */
// In a long fight a team can lose more than five. What counts then is still the gap.
const capped = lost => { const over = Math.max(0, Math.max(...lost) - 5); return lost.map(v => clamp(v - over, 0, 5)); };
const other = (log, team) => log.teams.find(t => t !== team);

// Every moment that changed a fight, with the state right after it. team is first in every pair.
export function moments(log, team = log.teams[0]) {
  const sides = [team, other(log, team)], ready = new Set(), sideOf = new Map(log.players.map(p => [p.name, sides.indexOf(p.team)]));
  const events = log.events;
  let i = 0;
  return log.fights.map((f, n) => {
    const after = n ? log.fights[n - 1].t1 : -1, from = Math.max(after, f.t0 - RULES.lookback);
    const lost = [0, 0], down = new Map(), hot = [];
    const list = [];
    let last = null;
    const state = t => {
      const ups = [0, 0], burn = [0, 0];
      for (const name of ready) if (!(t - down.get(name) < RULES.back)) ups[sideOf.get(name)]++;
      for (const h of hot) if (t - h.t <= RULES.recent) burn[h.side]++;
      return { t, lost: capped(lost), ups, hot: burn, quiet: last === null ? 0 : t - last };
    };
    const note = (kind, e, side, was) => list.push({ kind, was, t: e.t, at: e.at, side, player: e.victim?.player ?? e.player, hero: e.victim?.hero ?? e.hero, by: e.victim && e.team !== e.victim.team ? e.hero : null, ...state(e.t) });
    let open = false;
    for (; i < events.length && events[i].t <= f.t1; i++) {
      const e = events[i];
      if (!open && e.t > from) { open = true; list.push({ kind: 'open', at: f.start - (f.t0 - from), side: null, ...state(from) }); }
      if (e.type === 'round_start') { ready.clear(); continue; } // Ults do not carry over into the next round.
      const side = sides.indexOf(e.team);
      const was = open ? state(e.t) : null;
      if (e.type === 'ultimate_charged' && !e.copied && sideOf.get(e.player) >= 0) { ready.add(e.player); if (open) note('up', e, side, was); }
      else if (e.type === 'hero_swap') ready.delete(e.player);
      else if (e.type === 'ultimate_start' && !e.copied) {
        ready.delete(e.player);
        if (open && side >= 0) { hot.push({ t: e.t, side }); note('ult', e, side, was); }
      } else if (e.type === 'kill' && e.t >= f.t0) {
        const v = sides.indexOf(e.victim.team);
        if (v < 0) continue;
        lost[v]++; down.set(e.victim.player, e.t); last = e.t; note('kill', e, v, was);
      } else if (e.type === 'mercy_rez' && e.t >= f.t0) {
        const v = sides.indexOf(e.victim.team);
        if (v < 0) continue;
        lost[v]--; down.delete(e.victim.player); note('rez', e, v, was);
      }
    }
    return { number: f.number, fight: f, list, winner: f.winner === null ? null : sides.indexOf(f.winner) };
  });
}

/** One fight for the picture. swing is what each moment did to your chance, measured against the second before it. */
export const curve = (m, w) => m.list.map(s => ({ ...s, chance: chance(s, w), swing: s.was ? chance(s, w) - chance(s.was, w) : 0 }));

// Your chance at any second, for playback. Before the fight there is none yet, and after 15 quiet seconds it is decided.
export function chanceAt(m, t, w) {
  const s = m.list.findLast(x => x.t <= t);
  if (!s) return null;
  const kill = m.list.findLast(x => x.kind === 'kill' && x.t <= t);
  if (kill && t - kill.t >= RULES.quiet && t >= m.fight.t1) return m.winner === null ? .5 : m.winner === 0 ? 1 : 0;
  return chance({ ...s, quiet: kill ? t - kill.t : 0, hot: t - s.t > RULES.recent ? [0, 0] : s.hot }, w);
}

// When it was gone: two down on them, and never level again.
export function goneAt(m) {
  if (m.winner !== 1) return null;
  return m.list[m.list.findLastIndex(s => s.lost[0] - s.lost[1] < RULES.gone) + 1] || null;
}

/* ---------- A team in numbers ---------- */
// good: 'more' or 'less'. unit: what one count is.
export const NUMBERS = {
  first: { title: 'First kill', says: 'Fights where you got the first kill.', good: 'more', unit: '%', per: 'fights' },
  convert: { title: 'Finish it', says: 'Fights you won after getting the first kill.', good: 'more', unit: '%', per: 'fights with the first kill' },
  comeback: { title: 'Come back', says: 'Fights you won after losing the first player.', good: 'more', unit: '%', per: 'fights where you lost the first' },
  trade: { title: 'Trade', says: 'Your deaths that got a kill back within 5 seconds.', good: 'more', unit: '%', per: 'deaths' },
  cash: { title: 'Ult to kill', says: 'Your ults with a kill for the team within 6 seconds.', good: 'more', unit: '%', per: 'ults in fights' },
  extra: { title: 'Get out', says: 'Players you still lost after a lost fight went two down.', good: 'less', unit: 'each', per: 'lost fights' },
  held: { title: 'Died with ult', says: 'Your deaths with the ult ready.', good: 'less', unit: '%', per: 'deaths' },
  used: { title: 'Ults in a win', says: 'Ults you used in a fight you won.', good: 'less', unit: 'each', per: 'won fights' }
};

/** { id: [sum, chances, [fight numbers behind it]] } for one map. */
export function numbers(log, team) {
  const out = {}, add = (id, v, fight, bad) => { const g = out[id] ??= [0, 0, []]; g[0] += v; g[1]++; if (bad && !g[2].includes(fight)) g[2].push(fight); };
  const ready = new Set();
  for (const e of log.events) {
    if (e.type === 'ultimate_charged' && !e.copied) ready.add(e.player);
    else if (e.type === 'round_start') ready.clear();
    else if (e.type === 'hero_swap' || e.type === 'ultimate_start' && !e.copied) ready.delete(e.player);
    else if (e.type === 'kill' && e.victim.team === team) { const up = ready.has(e.victim.player); add('held', up ? 1 : 0, log.fights.find(f => e.t >= f.t0 && e.t <= f.t1)?.number, up); }
  }
  for (const m of moments(log, team)) {
    const f = m.fight, opener = f.kills[0], won = m.winner === null ? null : m.winner === 0;
    if (!opener) continue;
    const got = opener.victim.team !== team;
    add('first', got ? 1 : 0, f.number, !got);
    if (won !== null) add(got ? 'convert' : 'comeback', won ? 1 : 0, f.number, !won);
    for (const k of f.kills) if (k.victim.team === team && k.team !== team) {
      const back = f.kills.some(o => o.victim.team !== team && o.t >= k.t && o.t - k.t <= RULES.trade);
      add('trade', back ? 1 : 0, f.number, !back);
    }
    const ults = m.list.filter(s => s.kind === 'ult' && s.side === 0);
    for (const u of ults) { const hit = f.kills.some(k => k.victim.team !== team && k.t >= u.t && k.t - u.t <= RULES.cash); add('cash', hit ? 1 : 0, f.number, !hit); }
    if (won) add('used', ults.length, f.number, false);
    if (won === false) {
      const at = m.list.findIndex(s => s.kind === 'kill' && s.lost[0] - s.lost[1] >= RULES.gone);
      if (at >= 0) { const more = m.list.slice(at + 1).filter(s => s.kind === 'kill' && s.side === 0).length; add('extra', more, f.number, more > 0); }
    }
  }
  return out;
}
export function addUp(maps) {
  const out = {};
  for (const one of maps) for (const [id, [sum, n]] of Object.entries(one)) { const g = out[id] ??= [0, 0]; g[0] += sum; g[1] += n; }
  return out;
}

// Where a value sits among real teams, 0 to 100, always with 100 as the good end. Ties share the middle of their run.
export function place(value, ladder, good = 'more') {
  const below = ladder.filter(v => v < value).length, same = ladder.filter(v => v === value).length;
  let p;
  if (same) p = 100 * (below + (same - 1) / 2) / (ladder.length - 1);
  else if (!below) p = 0;
  else if (below === ladder.length) p = 100;
  else { const a = ladder[below - 1], b = ladder[below]; p = 100 * (below - 1 + (value - a) / (b - a)) / (ladder.length - 1); }
  return Math.round(good === 'less' ? 100 - p : p);
}
