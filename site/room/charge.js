// Rebuilds every player's ultimate charge from a finished log.
// The log says exactly when an ult came up. Between the last ult ending and that moment, charge grows with damage,
// healing and a passive trickle, so the share of that work already done at any second is the charge at that second.
const PASSIVE = 5;

export function buildCharge(log) {
  const work = new Map(log.players.map(p => [p.name, []]));
  for (const e of log.events) {
    if (e.type === 'damage' ? e.victim.team === e.team : e.type !== 'healing' || e.victim.player === e.player) continue;
    const list = work.get(e.player);
    if (list) list.push({ t: e.t, sum: (list.length ? list[list.length - 1].sum : 0) + e.amount });
  }
  const done = (player, t) => {
    const list = work.get(player) || [];
    let lo = 0, hi = list.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid].t <= t) lo = mid + 1; else hi = mid; }
    return (lo ? list[lo - 1].sum : 0) + PASSIVE * t;
  };

  const cycles = [];
  const open = new Map();
  const begin = (e, swapped) => {
    const c = { player: e.player, team: e.team, hero: e.hero, t0: e.t, ready: null, used: null, end: null, swapped };
    cycles.push(c); open.set(e.player, c);
    return c;
  };
  for (const e of log.events) {
    // Ults do not carry over into the next round, so everyone starts again.
    if (e.type === 'round_start' && e.t > 0) {
      for (const [player, c] of [...open]) { c.end ??= e.t; begin({ player, team: c.team, hero: c.hero, t: e.t }, false); }
      continue;
    }
    const c = open.get(e.player);
    // A copied hero's ult is not this player's own charge, but Echo's own Duplicate ends on the copied hero's name.
    if (e.copied && !(e.type === 'ultimate_end' && e.hero === c?.hero && c.used !== null)) continue;
    if (e.type === 'hero_spawn' && !c) begin(e, false);
    else if (e.type === 'hero_swap') {
      if (c) { if (e.t === 0) cycles.splice(cycles.indexOf(c), 1); else c.end = e.t; }
      begin(e, e.t > 0);
    } else if (e.type === 'ultimate_charged') (c && c.used === null ? c : begin(e, true)).ready ??= e.t;
    else if (e.type === 'ultimate_start') {
      const now = c && c.used === null ? c : begin(e, true);
      now.ready ??= e.t; now.used = e.t; now.usedAt = e.at;
    } else if (e.type === 'ultimate_end' && c?.used != null) { c.end = e.t; begin(e, false); }
  }

  const costs = {};
  for (const c of cycles) if (c.ready !== null && !c.swapped) {
    c.cost = done(c.player, c.ready) - done(c.player, c.t0);
    (costs[c.hero] ??= []).push(c.cost);
  }
  const median = list => { const s = [...list].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

  function at(player, t) {
    const c = cycles.findLast(x => x.player === player && x.t0 <= t);
    if (!c) return null;
    const base = { cycle: c, hero: c.hero, player, team: c.team, ready: false, active: false, pct: null, basis: null, eta: null };
    if (c.used !== null && t >= c.used) return { ...base, active: true, basis: 'log' };
    if (c.ready !== null && t >= c.ready) return { ...base, ready: true, pct: 100, eta: 0, basis: 'log' };
    if (c.ready !== null) base.eta = c.ready - t;
    if (c.swapped) return base; // Charge kept across a swap is not in the log.
    const spent = done(player, t) - done(player, c.t0);
    if (c.ready !== null) {
      const pct = log.hasDamage ? 100 * spent / Math.max(1, c.cost) : 100 * (t - c.t0) / Math.max(1, c.ready - c.t0);
      return { ...base, pct: Math.min(99, pct), basis: log.hasDamage ? 'rebuilt' : 'time only' };
    }
    if (log.hasDamage && costs[c.hero]) return { ...base, pct: Math.min(99, 100 * spent / median(costs[c.hero])), basis: 'estimated' };
    return base;
  }

  // Honest check of the method: predict each ult from the same hero's other ults, then compare with the log.
  function selfTest() {
    const tests = [];
    for (const [hero, list] of Object.entries(costs)) if (list.length > 1) list.forEach((cost, i) => {
      tests.push({ hero, error: 100 * cost / median(list.filter((_, j) => j !== i)) - 100 });
    });
    return tests;
  }
  return { cycles, at, costs, selfTest };
}
