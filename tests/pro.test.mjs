import test from 'node:test';
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { FIGHTS, GAMES, POINTS, TEAMS } from '../site/pro/fights.js';
import { ROLE } from '../site/room/words.js';
import { FACE } from '../site/room/art.js';
import { LEAD, RUN, STAGE, deal, hudAt, kills, firstKill, firstKillRate, planSaid } from '../site/pro/run.js';

test('every pro fight can be played and its winner matches its kills', () => {
  assert.ok(FIGHTS.length > 100);
  FIGHTS.forEach((f, i) => {
    assert.ok(GAMES[f.g] && POINTS[f.p] && STAGE[f.s] && f.point.length, `fight ${i}`);
    const k = kills(f);
    assert.equal(k[0].at, LEAD, `fight ${i} starts its first kill on time`);
    assert.deepEqual([0, 1].map(s => k.filter(x => x.side === s && x.at <= f.len - 6).length), f.lost, `fight ${i}`);
    assert.equal(f.won, f.lost[0] < f.lost[1] ? 0 : 1);
    assert.notEqual(f.lost[0], f.lost[1]);
  });
});

test('the HUD counts a player out from the kill until they are back', () => {
  const f = FIGHTS.find(x => x.outs.every(o => o[2] >= LEAD) && x.outs[0][3] < x.len), [side, slot, from, to] = f.outs[0];
  assert.deepEqual(hudAt(f, from - .1).alive, [5, 5]);
  assert.equal(hudAt(f, from).dead[side][slot], true);
  assert.equal(hudAt(f, to).dead[side][slot], false);
  for (const x of FIGHTS) for (let t = 0; t <= x.len; t += 3) assert.ok(hudAt(x, t).pct.every(p => p >= 0 && p <= 100));
});

test('a run is five different games and the same link deals the same run', () => {
  for (let seed = 1; seed < 200; seed++) {
    const run = deal(seed, FIGHTS);
    assert.equal(new Set(run.map(i => FIGHTS[i].g)).size, RUN);
    assert.deepEqual(run, deal(seed, FIGHTS));
  }
  assert.notDeepEqual(deal(1, FIGHTS), deal(2, FIGHTS));
});

test('the first kill rate leaves out fights that open with a trade', () => {
  const r = firstKillRate(FIGHTS);
  assert.equal(r.of, FIGHTS.filter(f => firstKill(f) !== null).length);
  assert.ok(r.of < FIGHTS.length && r.won / r.of > .7);
});

test('both teams always field one tank, two damage and two supports', () => {
  FIGHTS.forEach((f, i) => { for (const team of hudAt(f, LEAD).heroes) assert.equal(team.map(h => ROLE[h]).sort().join(), 'damage,damage,support,support,tank', `fight ${i}: ${team}`); });
});

test('a spoken plan is read without commas', () => {
  const planSaidHere = lines => planSaid(lines, ['Genji', 'Lúcio'], ['Zarya', 'Ana']);
  assert.deepEqual([...planSaidHere(["they have grav and we have beat let's use blade on ana go in three if we lose one back up"])].sort(), ['exit', 'ours', 'plan', 'theirs', 'timing']);
  assert.deepEqual([...planSaidHere(['focus ana first'])], ['target']);
  assert.equal(planSaidHere(['nice one', '']).size, 0);
});

test('an ult nobody in the fight has is not a call', () => {
  assert.equal(planSaid(['they have grav'], ['Genji'], ['Ana']).size, 0);
});

test('every team has a name and a logo', async () => {
  for (const id of GAMES.flatMap(g => g.teams)) { assert.ok(TEAMS[id], id); await access(new URL(`../site/pro/teams/${id}.webp`, import.meta.url)); }
});

test('every hero with a picture has a role and a spoken name', () => {
  for (const hero of Object.keys(FACE)) assert.ok(ROLE[hero], hero);
  assert.deepEqual([...planSaid(['they have panopticon, we use catnap'], ['Jetpack Cat'], ['Domina'])].sort(), ['plan', 'theirs']);
});
