import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLog } from '../site/room/log.js';
import { buildCharge } from '../site/room/charge.js';
import { demoLog } from '../site/room/demo.js';
import { chance, features, moments, curve, chanceAt, goneAt, numbers, addUp, place, NUMBERS } from '../site/odds/odds.js';
import { WEIGHTS, SEEN, CHECKED, BARS } from '../site/odds/model.js';
import { turns, mapTurns } from '../site/odds/turns.js';
import { deal, POOL, answer, average, ROUNDS } from '../site/odds/game.js';
import { rows, first, MATTERS, DOESNT, barsView } from '../site/odds/bars.js';

const stamp = t => `[${String(Math.floor(t / 3600)).padStart(2, '0')}:${String(Math.floor(t / 60) % 60).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}]`;
const log = lines => parseLog([[0, 'match_start,0,Busan,Control,Us,Them'], [0, 'round_start,0,1,Us,0,0,1'],
  ...['Us', 'Them'].flatMap(t => [1, 2, 3, 4, 5].map(i => [0, `hero_spawn,0,${t},${t}${i},Ana,0,0`])), ...lines].map(([t, s]) => `${stamp(t)} ${s}`).join('\n'));
const kill = (t, by, who) => [t, `kill,${t},${by.slice(0, -1)},${by},Ana,${who.slice(0, -1)},${who},Ana,Primary Fire,50,0,0`];
const ult = (t, who, what) => [t, `ultimate_${what},${t},${who.slice(0, -1)},${who},Ana,0,1`];
const near = (a, b, by = 1e-9) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);

test('one side\'s chance is always the rest of the other\'s', () => {
  for (const s of [{ lost: [0, 0], ups: [0, 0] }, { lost: [1, 3], ups: [2, 0], hot: [0, 1], quiet: 6 }, { lost: [2, 2], ups: [4, 1] }, { lost: [5, 5], ups: [0, 0] }]) {
    const flip = Object.fromEntries(Object.entries(s).map(([k, v]) => [k, Array.isArray(v) ? [v[1], v[0]] : v]));
    near(chance(s, WEIGHTS) + chance(flip, WEIGHTS), 1);
  }
  near(chance({ lost: [2, 2], ups: [1, 1] }, WEIGHTS), .5);
});
test('a kill always helps and a death always hurts, wherever the fight stands', () => {
  for (let a = 0; a < 5; a++) for (let b = 0; b < 5; b++) for (const ups of [[0, 0], [3, 0], [0, 3]]) {
    const now = chance({ lost: [a, b], ups }, WEIGHTS);
    assert.ok(chance({ lost: [a, b + 1], ups }, WEIGHTS) > now, `kill at ${a} ${b}`);
    assert.ok(chance({ lost: [a + 1, b], ups }, WEIGHTS) < now, `death at ${a} ${b}`);
  }
});
test('the odds agree with what really happened, in every common situation', () => {
  for (const [key, [won, seen]] of Object.entries(SEEN)) if (seen >= 1000) {
    const edge = Number(key.slice(2)), said = chance({ lost: [Number(key[0]), Number(key[1])], ups: [Math.max(0, edge), Math.max(0, -edge)] }, WEIGHTS);
    near(said, won / seen, .08);
  }
  for (const [said, was] of CHECKED) near(said, was, 4);
});
test('moments follow deaths, rezzes and ults, with the state just before kept', () => {
  const g = log([ult(40, 'Us1', 'charged'), ult(50, 'Us1', 'start'), kill(52, 'Us1', 'Them1'), kill(55, 'Them2', 'Us2'), [57, 'mercy_rez,57,Us,Us3,Mercy,Us,Us2,Ana']]);
  const [m] = moments(g, 'Us');
  assert.deepEqual(m.list.map(s => s.kind), ['open', 'ult', 'kill', 'kill', 'rez']);
  assert.deepEqual(m.list[0].ups, [1, 0]); assert.deepEqual(m.list[1].ups, [0, 0]); assert.deepEqual(m.list[1].was.ups, [1, 0]);
  assert.deepEqual(m.list.map(s => s.lost.join('')), ['00', '00', '01', '11', '01']);
  assert.equal(m.winner, 0);
  const [other] = moments(g, 'Them');
  assert.equal(other.winner, 1); near(curve(m, WEIGHTS)[2].chance + curve(other, WEIGHTS)[2].chance, 1);
  assert.ok(curve(m, WEIGHTS)[2].swing > .2 && curve(m, WEIGHTS)[3].swing < -.2);
});
test('playback: nothing before the fight, and the real result once it is over', () => {
  const g = log([kill(60, 'Them1', 'Us1'), kill(62, 'Them1', 'Us2')]), [m] = moments(g, 'Us');
  assert.equal(chanceAt(m, 20, WEIGHTS), null); near(chanceAt(m, 50, WEIGHTS), .5);
  assert.ok(chanceAt(m, 63, WEIGHTS) < .1); assert.equal(chanceAt(m, 90, WEIGHTS), 0);
});
test('a fight is gone at two down for good, not when they came back from it', () => {
  const g = log([kill(60, 'Them1', 'Us1'), kill(61, 'Them1', 'Us2'), kill(63, 'Us3', 'Them1'), kill(66, 'Them2', 'Us3'), kill(70, 'Them2', 'Us4')]);
  assert.equal(goneAt(moments(g, 'Us')[0]).t, 66); assert.equal(goneAt(moments(g, 'Them')[0]), null);
  assert.equal(goneAt(moments(log([kill(60, 'Them1', 'Us1')]), 'Us')[0]), null);
});
test('ults do not carry over into the next round', () => {
  const g = log([ult(40, 'Us1', 'charged'), [100, 'round_end,100,1,Us,1,0,0'], [101, 'round_start,101,2,Us,1,0,1'], kill(150, 'Them1', 'Us1')]);
  assert.deepEqual(moments(g, 'Us')[0].list[0].ups, [0, 0]); assert.deepEqual(numbers(g, 'Us').held.slice(0, 2), [0, 1]);
  assert.equal(buildCharge(g).at('Us1', 150).ready, false);
});
test('a fight with more than five deaths keeps its gap', () => {
  const g = log([...[1, 2, 3, 4, 5].map(i => kill(50 + i, 'Them1', `Us${i}`)), ...[1, 2, 3, 4, 5, 1, 2].map((n, i) => kill(60 + 2 * i, 'Us1', `Them${n}`))]), [m] = moments(g, 'Us');
  assert.equal(m.winner, 0); assert.deepEqual(m.list.at(-1).lost, [3, 5]); assert.ok(chance(m.list.at(-1), WEIGHTS) > .9);
});
test('someone back in a long fight counts again when their ult comes up', () => {
  const g = log([kill(50, 'Them1', 'Us1'), kill(60, 'Us2', 'Them1'), ult(62, 'Us1', 'charged'), kill(70, 'Us2', 'Them2')]);
  assert.deepEqual(moments(g, 'Us')[0].list.at(-1).ups, [1, 0]);
});
test('a reset called before the fight was gone is not missed', () => {
  const g = log([kill(60, 'Them1', 'Us1'), kill(66, 'Them1', 'Us2')]), at = g.fights[0].kills[0].at;
  const [x] = turns({ team: 'Us', calls: [{ start: at + 2, end: at + 3, text: 'reset', tags: new Set(['reset']) }] }, g, WEIGHTS);
  assert.ok(x.gone.call); near(x.gone.after, -4);
});
test('the numbers of one map', () => {
  const g = log([ult(40, 'Us1', 'charged'), kill(50, 'Them1', 'Us1'), kill(52, 'Them1', 'Us2'), kill(54, 'Them1', 'Us3'),
    ult(90, 'Us4', 'charged'), ult(98, 'Us4', 'start'), kill(100, 'Us4', 'Them1'), kill(103, 'Them2', 'Us5'), kill(106, 'Us4', 'Them2')]), n = numbers(g, 'Us');
  const two = id => n[id].slice(0, 2);
  assert.deepEqual(two('first'), [1, 2]); assert.deepEqual(two('convert'), [1, 1]); assert.deepEqual(two('comeback'), [0, 1]);
  assert.deepEqual(two('trade'), [1, 4]); assert.deepEqual(two('cash'), [1, 1]); assert.deepEqual(two('extra'), [1, 1]); assert.deepEqual(two('held'), [1, 4]); assert.deepEqual(two('used'), [1, 1]);
  assert.deepEqual(addUp([n, n]).trade, [2, 8]);
});
test('a place always has 100 as the good end', () => {
  assert.equal(place(5, [1, 2, 3, 4, 5]), 100); assert.equal(place(1, [1, 2, 3, 4, 5]), 0); assert.equal(place(1, [1, 2, 3, 4, 5], 'less'), 100);
  assert.equal(place(9, [1, 2, 3]), 100); assert.equal(place(0, [1, 2, 3]), 0); assert.equal(place(2.5, [1, 2, 3]), 75); assert.equal(place(1, [1, 1, 1]), 50);
  for (const id of Object.keys(NUMBERS)) assert.ok(Math.abs(place(BARS[id].one[20], BARS[id].one, NUMBERS[id].good) - 50) <= 12, id);
});
test('numbers with no link to winning are never handed out as the thing to work on', () => {
  assert.deepEqual(DOESNT, ['held', 'used']);
  const all = Object.fromEntries([...MATTERS, ...DOESNT].map(id => [id, [5, 10]]));
  const bad = first(rows({ ...all, held: [10, 10], used: [90, 10] }, 1));
  assert.ok(MATTERS.includes(bad.id));
  assert.equal(first(rows({ first: [0, 4] }, 1)), null, 'four chances say nothing');
  assert.equal(first(rows({ trade: [1, 10] }, 1)).goal, BARS.trade.one[20]);
  assert.equal(first(rows({ extra: [40, 10] }, 1)).goal, BARS.extra.one[20], 'fewer is better');
  assert.equal(first(rows({ trade: [10, 10] }, 1)).goal, null);
  assert.match(barsView(rows({ first: [0, 4] }, 1)), /too few to compare/);
});
test('the game asks fair questions and never the same one twice', () => {
  let seed = 7; const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 50; i++) {
    const list = deal(random); assert.equal(list.length, ROUNDS);
    assert.equal(new Set(list.map(q => [[...q.lost, q.edge].join(), [q.lost[1], q.lost[0], -q.edge].join()].sort()[0])).size, ROUNDS);
  }
  for (const q of POOL) assert.ok(answer(q) >= 2 && answer(q) <= 98 && q.seen >= 1000 && q.lost.every((d, s) => 5 - d >= Math.max(0, s ? -q.edge : q.edge)));
  assert.equal(average([10, 20]), 15);
});
test('turning points carry what was said, silence, and the reset', () => {
  const g = log([kill(60, 'Them1', 'Us1'), kill(63, 'Them1', 'Us2'), kill(70, 'Them1', 'Us3')]), at = g.fights[0].kills[0].at;
  const call = (start, text, tags = []) => ({ start, end: start + 1, text, tags: new Set(tags) });
  const R = { team: 'Us', calls: [call(at - 20, 'hold'), call(at + 8, 'reset', ['reset'])] }, [x] = turns(R, g, WEIGHTS);
  assert.equal(x.won, false); assert.equal(x.worst.t, 60); assert.deepEqual(x.worst.lines, []); near(x.worst.silent, 19);
  near(x.gone.after, 5); assert.equal(x.gone.deaths, 1);
  const quiet = mapTurns({ team: 'Us', calls: [{ ...call(at + 8, 'reset', ['reset']), skipped: true }] }, g, WEIGHTS);
  assert.deepEqual(quiet.gone, { fights: 1, called: 0, deaths: 1, ults: 0 }); assert.equal(quiet.all[0].worst.silent, null);
});
test('the demo scrim reads without gaps', () => {
  const g = parseLog(demoLog());
  for (const team of g.teams) for (const m of moments(g, team)) for (const s of curve(m, WEIGHTS)) { assert.ok(s.chance > 0 && s.chance < 1); assert.ok(features(s).every(Number.isFinite)); }
});
