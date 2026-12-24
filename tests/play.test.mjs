import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readdir } from 'node:fs/promises';
import { parseLog } from '../site/room/log.js';
import { buildCharge } from '../site/room/charge.js';
import { buildWords } from '../site/room/words.js';
import { matchRoster } from '../site/room/import.js';
import { review } from '../site/room/grade.js';
import { demoLog, demoSegments, DEMO_LAG } from '../site/room/demo.js';
import { fightScript, pace, board, rounds, breakdown, awards, KINDS } from '../site/room/play.js';
import { FACE, MAPS, face, cut, mapArt } from '../site/room/art.js';

const segments = demoSegments(), words = buildWords();
const setup = (text = demoLog(), list = segments, edits = {}, team = 'Harbor') => {
  const log = parseLog(text), charge = buildCharge(log);
  const roster = matchRoster([...new Set(list.map(s => s.speaker))], log);
  return { log, charge, R: review({ log, charge, words, segments: list, roster, team, offset: -DEMO_LAG, edits }) };
};
const { log, charge, R } = setup();
const scripts = R.fights.map(f => fightScript(R, log, f.number));
const near = (a, b, text) => assert.ok(Math.abs(a - b) < 1e-6, `${text ?? ''} ${a} is not ${b}`);

test('a fight script runs in time order and stays inside its span', () => {
  for (const s of scripts) {
    assert.ok(s.items.length > 0);
    assert.ok(s.from < s.fight.start && s.to > s.fight.end);
    s.items.forEach((it, i) => {
      assert.ok(it.at >= s.from && it.at <= s.to, `fight ${s.fight.number}: ${it.kind} at ${it.at} is outside ${s.from} to ${s.to}`);
      if (i) assert.ok(it.at >= s.items[i - 1].at);
    });
  }
});

test('a fight script has every kill of its own fight once, on the right side', () => {
  for (const s of scripts) {
    const shown = s.items.filter(i => i.kind === 'kill');
    assert.deepEqual(shown.map(k => [k.at, k.player]), s.fight.kills.map(k => [k.at, k.victim.player]));
    assert.equal(shown.filter(k => k.ours).length, s.fight.kills.filter(k => k.victim.team === 'Harbor').length);
  }
  const said = scripts.flatMap(s => s.items.filter(i => i.kind === 'say').map(i => i.call.id));
  assert.equal(new Set(said).size, said.length, 'a line is played in two fights');
});

test('swapping sides flips who lost the kill and whose ult it was', () => {
  const other = setup(demoLog(), segments, {}, log.teams.find(t => t !== 'Harbor'));
  const flip = fightScript(other.R, other.log, 1).items.filter(i => i.kind !== 'say'), own = scripts[0].items.filter(i => i.kind !== 'say');
  const both = own.filter(a => flip.some(b => b.kind === a.kind && b.at === a.at && b.player === a.player));
  assert.ok(both.length > 0);
  for (const a of both) assert.equal(flip.find(b => b.kind === a.kind && b.at === a.at && b.player === a.player).ours, !a.ours);
});

test('playback only moves forward, starts at from and ends at to with everything shown', () => {
  for (const voice of [false, true]) for (const s of scripts) {
    const p = pace(s, voice);
    near(p.at(0), s.from); near(p.at(p.length), s.to);
    assert.equal(p.shown(0), 0); assert.equal(p.shown(p.length), s.items.length);
    let at = -Infinity, shown = 0;
    for (let i = 0; i <= 400; i++) {
      const x = p.length * i / 400, now = p.at(x), n = p.shown(x);
      assert.ok(Number.isFinite(now) && now >= at - 1e-9 && n >= shown);
      at = now; shown = n;
    }
    s.items.forEach((_, i) => { assert.equal(p.shown(p.startOf(i)) >= i + 1, true); assert.ok(p.shown(p.startOf(i) - 1e-6) <= i); });
  }
});

test('reading speed skips dead air', () => {
  const quiet = pace({ from: 0, to: 300, items: [{ kind: 'kill', at: 150, end: 150 }] });
  assert.ok(quiet.length < 10);
  assert.equal(pace({ from: 5, to: 9, items: [] }).shown(0), 0);
});

test('with voices, no line is cut shorter than it was spoken', () => {
  for (const s of scripts) {
    const p = pace(s, true);
    s.items.forEach((it, i) => {
      if (it.kind !== 'say') return;
      const next = i + 1 < s.items.length ? p.startOf(i + 1) : p.length;
      assert.ok(next - p.startOf(i) >= it.end - it.at, `"${it.call.text}" gets ${next - p.startOf(i)}s of ${it.end - it.at}s`);
    });
  }
});

test('the board has five a side with a charge from 0 to 100, or none', () => {
  for (const s of scripts) for (let at = s.from; at <= s.to; at += 1.5) {
    const all = board(R, log, charge, at);
    assert.equal(all.filter(x => x.ours).length, 5); assert.equal(all.filter(x => !x.ours).length, 5);
    for (const x of all) {
      assert.ok(x.pct === null || x.pct >= 0 && x.pct <= 100, `${x.player} ${x.pct}`);
      assert.ok(FACE[x.hero], x.hero);
      assert.ok(!(x.up && x.active));
    }
  }
});

test('a killed player goes down, then comes back', () => {
  for (const k of log.events.filter(e => e.type === 'kill')) {
    const down = at => board(R, log, charge, at).find(x => x.player === k.victim.player).down;
    const again = log.events.some(e => e.type === 'kill' && e !== k && e.victim.player === k.victim.player && Math.abs(e.at - k.at) < 45);
    assert.equal(down(k.at), true);
    if (!again) { assert.equal(down(k.at - .5), false); assert.equal(down(k.at + 40), false); }
  }
});

test('a rez puts the player back on the board early', () => {
  const small = setup(['[00:00:00] ,match_start,0,Ilios,Control,A,B', '[00:00:00] ,hero_spawn,0,A,p,Ana,0,0', '[00:00:00] ,hero_spawn,0,A,m,Mercy,0,0', '[00:00:00] ,hero_spawn,0,B,q,Genji,0,0',
    '[00:01:00] ,kill,60,B,q,Genji,A,p,Ana,Primary Fire,10,0,0', '[00:01:03] ,mercy_rez,63,A,m,Mercy,A,p,Ana,0'].join('\n'), [], {}, 'A');
  const down = t => board(small.R, small.log, small.charge, small.log.clock.toWall(t, 0)).find(x => x.player === 'p').down;
  assert.deepEqual([down(59), down(61), down(63.5)], [false, true, false]);
});

test('the guessing game uses at most five calls, all checked against rebuilt charge', () => {
  const list = rounds(R);
  assert.ok(list.length > 0 && list.length <= 5);
  assert.equal(rounds(R, 2).length, Math.min(2, list.length));
  for (const c of list) {
    assert.equal(c.basis, 'rebuilt'); assert.equal(c.side, 'theirs');
    assert.ok(c.truth >= 0 && c.truth <= 100 && Number.isFinite(c.value) && Number.isFinite(c.miss));
    assert.ok(c.last === null || c.last > 0); assert.ok(c.fights >= 0);
  }
  assert.ok(list.every((c, i) => !i || c.at >= list[i - 1].at));
  const plain = demoLog().split('\n').filter(l => !/,(damage|healing),/.test(l)).join('\n');
  const bare = setup(plain);
  assert.equal(bare.log.hasDamage, false);
  assert.deepEqual(rounds(bare.R), []);
});

test('each line is counted once, so the kinds add up to all of it', () => {
  const kinds = breakdown(R.calls);
  near(kinds.reduce((s, k) => s + k.share, 0), 1);
  assert.equal(kinds.reduce((s, k) => s + k.n, 0), R.calls.length);
  assert.deepEqual(kinds.map(k => k.id), KINDS.map(k => k[0]));
  const cut = setup(demoLog(), segments, { [R.calls[0].id]: { skip: true } });
  assert.equal(breakdown(cut.R.calls).reduce((s, k) => s + k.n, 0), R.calls.length - 1);
  assert.ok(breakdown([]).every(k => k.n === 0 && k.share === 0));
});

test('every player gets one title and nobody shares one', () => {
  for (const r of [R, setup(demoLog(), segments.slice(0, 12)).R]) {
    const won = awards(r), titles = Object.values(won).map(a => a.title).filter(t => t !== 'In the call');
    assert.deepEqual(Object.keys(won).sort(), r.comms.people.map(p => p.who).sort());
    assert.equal(new Set(titles).size, titles.length);
    for (const a of Object.values(won)) { assert.ok(a.title); assert.match(a.line, /\d/); assert.doesNotMatch(a.line, /undefined|NaN/); }
  }
  assert.deepEqual(awards(setup(demoLog(), []).R), {});
});

test('every hero and map has its pictures', async () => {
  const at = path => new URL(path, new URL('../site/room/', import.meta.url));
  for (const hero of Object.keys(FACE)) { await access(at(face(hero))); await access(at(cut(hero))); }
  for (const map of Object.keys(MAPS)) await access(at(mapArt(map)));
  const used = { face: new Set(Object.values(FACE)), cut: new Set(Object.values(FACE)), map: new Set(Object.values(MAPS)) };
  for (const [dir, names] of Object.entries(used)) for (const file of await readdir(at(`../assets/art/${dir}/`))) assert.ok(names.has(file.replace('.webp', '')), `${dir}/${file} is never used`);
  assert.equal(face('Nobody'), null); assert.equal(cut('Nobody'), null);
  await access(at(mapArt('A map from next year')));
  assert.equal(mapArt('Lijiang Tower (Lunar New Year)'), mapArt('Lijiang Tower'));
});
