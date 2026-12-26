// What decided a fight, read straight from the ScrimTime log: who died first, who was being shot, which ults were spent.
// Damage rows add up to the game's own "damage taken" stat, so nothing here is estimated.
export const FACTORS = { lookback: 12, burst: 5, trade: 5 };

const total = list => list.reduce((sum, e) => sum + e.amount, 0);
const ranked = (log, team, taken) => log.players.filter(p => p.team === team).map(p => ({ player: p.name, taken: taken(p.name) })).sort((a, b) => b.taken - a.taken);

export function factors(log, charge, team, fight) {
  const foe = log.teams.find(t => t !== team), first = fight.kills[0];
  // Same 12-second look back as Parsertime, but never into the fight before.
  const from = Math.max(fight.t0 - FACTORS.lookback, log.fights[fight.number - 2]?.t1 ?? 0);
  const during = log.events.filter(e => e.t > from && e.t <= fight.t1);
  const hits = during.filter(e => e.type === 'damage');
  const hero = (player, at) => log.players.find(p => p.name === player)?.heroes.findLast(h => h.at <= at)?.hero;
  const side = name => ranked(log, name, player => total(hits.filter(e => e.victim.player === player)))
    .map(p => ({ ...p, hero: hero(p.player, fight.start) || log.players.find(x => x.name === p.player).heroes[0]?.hero, died: fight.kills.some(k => k.victim.player === p.player) }));

  let death = null;
  if (first) {
    const { victim } = first, before = log.events.filter(e => e.t > first.t - FACTORS.burst && e.t <= first.t && e.victim?.player === victim.player);
    const shots = before.filter(e => e.type === 'damage' && e.team !== victim.team);
    const reply = fight.kills.find(k => k.victim.team !== victim.team && k.t >= first.t && k.t - first.t <= FACTORS.trade);
    death = {
      player: victim.player, hero: victim.hero, ours: victim.team === team, at: first.at,
      by: first.team === victim.team ? null : first.hero,
      taken: total(shots), from: new Set(shots.map(e => e.player)).size, healed: total(before.filter(e => e.type === 'healing')),
      trade: reply ? { hero: reply.victim.hero, after: reply.t - first.t } : null,
      rezzed: fight.rezzes.some(r => r.victim.player === victim.player)
    };
  }
  const ults = name => during.filter(e => e.type === 'ultimate_start' && !e.copied && e.team === name).length;
  const held = fight.kills.filter(k => charge.at(k.victim.player, k.t)?.ready).map(k => ({ player: k.victim.player, hero: k.victim.hero, ours: k.victim.team === team }));
  return { fight: fight.number, death, damage: hits.length ? { ours: side(team), theirs: side(foe) } : null, ults: { ours: ults(team), theirs: ults(foe) }, held };
}

// The same things over the whole map.
export function mapFactors(log, charge, team) {
  const list = log.fights.map(f => factors(log, charge, team, f)).filter(f => f.death), won = f => log.fights[f.fight - 1].winner === team;
  const tally = ours => { const some = list.filter(f => f.death.ours === ours && log.fights[f.fight - 1].winner); return { fights: some.length, won: some.filter(won).length }; };
  const mine = log.players.filter(p => p.team === team), taken = damageTaken(log);
  return {
    weDied: tally(true), theyDied: tally(false),
    first: mine.map(p => ({ player: p.name, hero: list.findLast(f => f.death.player === p.name)?.death.hero || p.heroes.at(-1)?.hero, n: list.filter(f => f.death.player === p.name).length })).sort((a, b) => b.n - a.n),
    taken: taken && ranked(log, team, player => taken.get(player) || 0),
    held: list.flatMap(f => f.held).filter(h => h.ours).length
  };
}

// Damage taken is in every ScrimTime log as a running total per hero, printed again at each round end, so the highest is the last.
// Without those rows it is added up from the damage log.
function damageTaken(log) {
  const stats = log.events.filter(e => e.type === 'player_stat'), rows = log.events.filter(e => e.type === 'damage');
  if (!stats.length && !rows.length) return null;
  const out = new Map(), add = (player, n) => out.set(player, (out.get(player) || 0) + n);
  const heroes = new Map();
  for (const e of stats) { const key = JSON.stringify([e.player, e.hero]); heroes.set(key, Math.max(heroes.get(key) || 0, e.taken)); }
  if (stats.length) for (const [key, n] of heroes) add(JSON.parse(key)[0], n);
  else for (const e of rows) add(e.victim.player, e.amount);
  return out;
}
