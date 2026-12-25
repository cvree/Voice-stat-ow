// The rules of Call It. Pure functions: no page, no clock.
import { readCall } from '../room/calls.js';
import { buildWords } from '../room/words.js';
import { FACE } from '../room/art.js';

export const LEAD = 15;      // the first kill always lands 15 seconds in
export const RUN = 5;
export const STAGE = {
  first: 'First fight', neutral: 'Nobody has the point', held: 'Point is held',
  seventy: 'Past 70%', last: 'On 99%'
};

// The same link always deals the same five fights, so two people can play one run.
export function deal(seed, fights, count = RUN) {
  let n = seed >>> 0 || 1;
  const random = () => { n = (n + 0x6d2b79f5) >>> 0; let x = Math.imul(n ^ n >>> 15, 1 | n); x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x; return ((x ^ x >>> 14) >>> 0) / 4294967296; };
  const pool = fights.map((_, i) => i), run = [], games = new Set();
  while (run.length < count && pool.length) {
    const i = pool.splice(Math.floor(random() * pool.length), 1)[0];
    if (games.has(fights[i].g)) continue;   // five fights, five different games
    games.add(fights[i].g); run.push(i);
  }
  return run;
}

const NAME = Object.fromEntries(Object.entries(FACE).map(([name, id]) => [id, name]));

/** What the broadcast HUD shows t seconds in. */
export function hudAt(fight, t) {
  const dead = [Array(5).fill(false), Array(5).fill(false)];
  for (const [side, slot, from, to] of fight.outs) if (t >= from && t < to) dead[side][slot] = true;
  const hero = Array(10);
  for (const [from, slot, id] of fight.heroes) if (from <= t) hero[slot] = NAME[id];
  let now = fight.point[0];
  for (const p of fight.point) { if (p[0] > t) break; now = p; }
  return { heroes: [hero.slice(0, 5), hero.slice(5)], dead, alive: dead.map(s => s.filter(d => !d).length), pct: [now[1], now[2]], holder: now[3] };
}

/** The deaths that belong to the fight, in order, with the hero each player was on. */
export const kills = fight => fight.outs.filter(o => o[2] >= LEAD).map(([side, slot, at]) => ({ side, slot, at, hero: hudAt(fight, at).heroes[side][slot] })).sort((a, b) => a.at - b.at);

/** Side that got the first kill, or null when both lost a player at the same moment. */
export function firstKill(fight) {
  const sides = new Set(kills(fight).filter(k => k.at === LEAD).map(k => 1 - k.side));
  return sides.size === 1 ? [...sides][0] : null;
}

/** How often the side with the first kill ends up winning. */
export function firstKillRate(fights) {
  const clear = fights.filter(f => firstKill(f) !== null);
  return { won: clear.filter(f => firstKill(f) === f.won).length, of: clear.length };
}

export const STEPS = [['theirs', 'Their ults'], ['ours', 'Our ults'], ['plan', 'Ult plan'], ['target', 'First target'], ['timing', 'When we go'], ['exit', 'Way out']];
const words = buildWords();

/** Which parts of a fight plan were said, with the heroes really in the fight. The same reader Fight Room uses on a scrim. */
export function planSaid(lines, ours, theirs) {
  const lineup = { ours: new Set(ours), theirs: new Set(theirs), own: null };
  const said = new Set();
  for (const line of lines) {
    // Speech recognition returns no commas, so each new thought is given one.
    const text = line.replace(/\s+(?:and\s+)?(?=(?:we|i|they) (?:have|got)\b|let'?s\b|focus\b|if (?:we|it)\b)/gi, ', ');
    const c = readCall({ text }, lineup, words);
    for (const x of c.claims) said.add(x.side);
    if (c.ults.length) said.add('plan');
    if (c.targets.length) said.add('target');
    if (c.timing) said.add('timing');
    if (c.exit) said.add('exit');
  }
  return said;
}
