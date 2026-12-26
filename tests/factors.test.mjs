import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLog } from '../site/room/log.js';
import { buildCharge } from '../site/room/charge.js';
import { factors, mapFactors } from '../site/room/factors.js';
import { demoLog } from '../site/room/demo.js';

const read = rows => parseLog(['match_start,0,Ilios,Control,A,B', 'round_start,0,1,0,0,0,0', ...['A,a1,Ana', 'A,a2,Genji', 'B,b1,Winston', 'B,b2,Tracer'].map(p => `hero_spawn,0,${p},0,0`), ...rows]
  .map(line => { const s = Math.floor(Number(line.split(',')[1])); return `[00:${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}] ,${line}`; }).join('\n'));
const hit = (t, a, b, n) => `damage,${t},${a},${b},Primary Fire,${n},0,0,(1, 2, 3),(1, 2, 3)`;
const kill = (t, a, b) => `kill,${t},${a},${b},Primary Fire,1,0,0`;
const A1 = 'A,a1,Ana', A2 = 'A,a2,Genji', B1 = 'B,b1,Winston', B2 = 'B,b2,Tracer';
const of = (log, n = 1) => factors(log, buildCharge(log), 'A', log.fights[n - 1]);

test('the first death knows who shot, who healed and whether it was traded', () => {
  const { death } = of(read([hit(20, B1, A1, 500), hit(27, B1, A1, 100), hit(28, B2, A1, 50), `healing,29,${A2},${A1},Primary Fire,30,0`, kill(30, B2, A1), kill(33, A2, B1)]));
  assert.deepEqual([death.player, death.ours, death.by, death.taken, death.from, death.healed], ['a1', true, 'Tracer', 150, 2, 30]);
  assert.equal(death.trade.hero, 'Winston');
  assert.equal(of(read([kill(30, B2, A1), kill(36, A2, B1)])).death.trade, null);
});

test('a player who kills themselves has no killer', () => {
  const { death } = of(read([kill(30, A1, A1)]));
  assert.equal(death.by, null);
  assert.equal(death.ours, true);
});

test('damage counts from 12 seconds before the first kill and never from the fight before', () => {
  const log = read([hit(10, B1, A1, 1), hit(25, B1, A1, 10), kill(30, B2, A1), hit(31, B1, A2, 7), hit(40, B1, A1, 100), kill(46, A2, B1)]);
  assert.equal(log.fights.length, 2);
  assert.deepEqual(of(log).damage.ours.map(p => [p.player, p.taken]), [['a1', 10], ['a2', 0]]);
  assert.deepEqual(of(log, 2).damage.ours.map(p => [p.player, p.taken]), [['a1', 100], ['a2', 0]]);
});

test('without damage rows the first death still shows, and damage says nothing', () => {
  const f = of(read([kill(30, B2, A1)]));
  assert.equal(f.damage, null);
  assert.equal(f.death.taken, 0);
});

test('dying with an ult ready is noted', () => {
  assert.deepEqual(of(read([`ultimate_charged,20,${A1},0,1`, kill(30, B2, A1)])).held.map(h => h.player), ['a1']);
  assert.equal(of(read([`ultimate_charged,20,${A1},0,1`, `ultimate_start,25,${A1},0,1`, `ultimate_end,26,${A1},0,1`, kill(30, B2, A1)])).held.length, 0);
});

test('damage taken over a map uses the last running total, once', () => {
  const stat = (t, round, taken) => `player_stat,${t},${round},${A1},0,0,0,0,0,0,0,0,0,${taken},0`;
  const log = read([kill(30, B2, A1), stat(50, 1, 400), stat(90, 2, 900), stat(90, 2, 900)]);
  assert.equal(mapFactors(log, buildCharge(log), 'A').taken.find(p => p.player === 'a1').taken, 900);
});

test('the demo tells a believable story', () => {
  const log = parseLog(demoLog()), m = mapFactors(log, buildCharge(log), 'Harbor');
  assert.equal(m.weDied.fights + m.theyDied.fights, log.fights.filter(f => f.winner).length);
  for (const f of log.fights) { const x = factors(log, buildCharge(log), 'Harbor', f); assert.ok(x.death.taken > 0 && x.death.from >= 2, `fight ${f.number}`); }
});
