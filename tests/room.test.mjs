import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLog, splitFields } from '../site/room/log.js';
import { buildCharge } from '../site/room/charge.js';
import { buildWords } from '../site/room/words.js';
import { readCall } from '../site/room/calls.js';
import { parseTranscript, matchRoster } from '../site/room/import.js';
import { review, findOffset } from '../site/room/grade.js';
import { demoLog, demoSegments, DEMO_LAG } from '../site/room/demo.js';

const log = parseLog(demoLog()), charge = buildCharge(log), words = buildWords();
const segments = demoSegments();
const roster = matchRoster([...new Set(segments.map(s => s.speaker))], log);
const run = (edits = {}, list = segments, offset = -DEMO_LAG) => review({ log, charge, words, segments: list, roster, team: 'Harbor', offset, edits });
const lineup = { ours: new Set(['Winston', 'Tracer', 'Sojourn', 'Kiriko', 'Lúcio']), theirs: new Set(['Reinhardt', 'Genji', 'Cassidy', 'Ana', 'Brigitte']), own: 'Lúcio' };
const read = (text, team = lineup) => readCall({ speaker: 'x', start: 0, end: 2, text }, team, words);
const claims = text => read(text).claims.map(c => `${c.side} ${c.hero} ${c.state}${c.value ?? ''}`);

test('log rows keep coordinates whole and restore censored kills', () => {
  assert.deepEqual(splitFields('kill,1,(1.0, 2.0, 3.0),x'), ['kill', '1', '(1.0, 2.0, 3.0)', 'x']);
  const small = parseLog(['[00:00:00] ,match_start,0,Ilios,Control,A,B', '[00:00:00] ,hero_spawn,0,A,p,Ana,0,0', '[00:00:00] ,hero_spawn,0,B,q,Genji,0,0', '[00:01:05] ,****,5.5,B,q,Genji,A,p,Ana,Primary Fire,10,0,0'].join('\n'));
  assert.equal(small.fights.length, 1);
  assert.equal(small.fights[0].winner, 'B');
  assert.throws(() => parseLog('hello'), /not a ScrimTime log/);
});

test('fights split when kills are more than 15 seconds apart', () => {
  const row = (t, s) => `[00:00:${String(s).padStart(2, '0')}] ,kill,${t},A,p,Ana,B,q,Genji,x,1,0,0`;
  const text = gap => ['[00:00:00] ,match_start,0,Ilios,Control,A,B', row(1, 1), row(1 + gap, 1 + gap)].join('\n');
  assert.equal(parseLog(text(15)).fights.length, 1);
  assert.equal(parseLog(text(16)).fights.length, 2);
});

test('real time comes back from match time, across the break between rounds', () => {
  for (const t of [10, 200, 300, 460]) {
    const at = log.clock.toWall(t, t < 262 ? 0 : 1);
    assert.ok(Math.abs(log.clock.toGame(at) - t) < .01);
    assert.ok(Math.abs(at - (t + (t < 262 ? 58.4 : 91.7))) < .5);
  }
});

test('charge starts at zero, only rises, and reaches 100 exactly when the log says so', () => {
  for (const c of charge.cycles.filter(c => c.ready !== null && !c.swapped)) {
    assert.ok(charge.at(c.player, c.t0 + .01).pct < 2);
    let before = 0;
    for (let t = c.t0; t < c.ready; t += 2) { const { pct } = charge.at(c.player, t); assert.ok(pct >= before - 1e-9); before = pct; }
    assert.ok(charge.at(c.player, c.ready - .001).pct > 90);
    assert.equal(charge.at(c.player, c.ready).ready, true);
  }
});

test('ult calls are read the way players say them', () => {
  assert.deepEqual(claims('They have nano and shatter.'), ['theirs Ana ready', 'theirs Reinhardt ready']);
  assert.deepEqual(claims("Genji's like seventy five, their Ana is sixty."), ['theirs Genji percent75', 'theirs Ana percent60']);
  assert.deepEqual(claims('Blade in ten.'), ['theirs Genji eta10']);
  assert.deepEqual(claims('My beat is eighty.'), ['ours Lúcio percent80']);
  assert.deepEqual(claims("They don't have blade."), ['theirs Genji absent']);
  assert.deepEqual(claims('they have nano blade is 80 no rally'), ['theirs Ana ready', 'theirs Genji percent80', 'theirs Brigitte absent']);
  assert.deepEqual(claims('If they nano Rein we back out.'), []);
  assert.deepEqual(claims('Go on Ana.'), []);
});

test('a hero on both teams is left unsure unless the line says whose it is', () => {
  const mirror = { ...lineup, theirs: new Set([...lineup.theirs, 'Lúcio']), own: 'Winston' };
  assert.equal(read('Beat is up.', mirror).claims[0].sure, false);
  assert.deepEqual([read('They have beat.', mirror).claims[0].side, read('They have beat.', mirror).claims[0].sure], ['theirs', true]);
});

test('plans, go calls and resets are told apart', () => {
  assert.deepEqual(read('Save beat for shatter.').ults, [{ hero: 'Lúcio', intent: 'answer', to: 'Reinhardt' }]);
  assert.deepEqual(read('Hold overclock.').ults, [{ hero: 'Sojourn', intent: 'hold' }]);
  assert.ok(read('Go go.').tags.has('engage'));
  assert.ok(!read('Just hold, no commit.').tags.has('engage'));
  assert.ok(read("It's lost, reset.").tags.has('reset'));
  assert.ok(!read('If Quill dies we back out.').tags.has('reset'));
});

test('ult calls are graded against the log', () => {
  const r = run();
  const find = text => r.ults.claims.filter(c => c.text.startsWith(text));
  assert.equal(find('Rein shatter')[0].verdict, 'close');
  const low = find('They used nano. Blade fifty').find(c => c.hero === 'Genji');
  assert.equal(low.verdict, 'wrong');
  assert.ok(low.miss < -20);
  const danger = find('They used high noon last fight')[0];
  assert.equal(danger.verdict, 'wrong'); assert.equal(danger.danger, true);
  assert.deepEqual(r.ults.uses.filter(u => !u.warned).map(u => u.hero), ['Brigitte', 'Reinhardt', 'Cassidy']);
  assert.ok(r.ults.check.n >= 4 && r.ults.check.error < 10);
});

test('plan followed and fight won are judged separately', () => {
  const by = Object.fromEntries(run().plans.map(p => [p.fight, p]));
  assert.deepEqual([by[2].caller, by[2].followed, by[2].won], ['Bell', false, false]);
  assert.match(by[2].jobs[0].note, /after it/);
  assert.equal(by[4].planned, false);
  assert.deepEqual([by[6].followed, by[6].won], [true, false]);
  assert.deepEqual([by[1].followed, by[1].won], [false, true]);
  assert.deepEqual([by[9].caller, by[9].followed, by[9].won, by[9].ticked], ['Rook', true, true, 7]);
});

test('a coach can throw out a line and every count follows', () => {
  const before = run(), call = before.calls.find(c => c.text.startsWith('They used high noon last fight'));
  const after = run({ [call.id]: { skip: true } });
  assert.equal(after.ults.claims.length, before.ults.claims.length - 1);
  assert.ok(!after.ults.trackers.some(t => t.who === 'Sable'));
});

test('no comms and no roster match still gives a review', () => {
  const empty = run({}, []);
  assert.equal(empty.fights.length, 9);
  assert.equal(empty.ults.uses.every(u => !u.warned), true);
  assert.equal(empty.comms.people.length, 0);
});

test('voice and log line up on their own, and random speech does not look like a match', () => {
  const words = buildWords(), range = [-600, 600];
  for (const shift of [0, -90, 200]) {
    const moved = segments.map(s => ({ ...s, start: s.start + shift, end: s.end + shift }));
    const found = findOffset({ log, segments: moved, words, range });
    assert.ok(Math.abs(found.offset - (-DEMO_LAG - shift)) <= 2, `${found.offset}`);
    assert.ok(found.strength >= 2);
  }
  const scattered = segments.map((s, i) => ({ ...s, start: (i * 197.3) % 560 }));
  assert.ok(findOffset({ log, segments: scattered, words, range }).strength < 2);
});

test('transcripts load from every supported tool', () => {
  const cpp = parseTranscript('{"transcription":[{"offsets":{"from":1200,"to":1800},"text":" nano"}]}', '2-blue_bee.json');
  assert.deepEqual(cpp.segments, [{ speaker: 'blue_bee', start: 1.2, end: 1.8, text: 'nano' }]);
  assert.equal(parseTranscript('{"segments":[{"start":1,"end":2,"text":" go"}]}', 'rook.flac.json').segments[0].speaker, 'rook');
  assert.equal(parseTranscript('{"speakers":[{"name":"a","segments":[{"start":0,"end":1,"text":"go"}]}]}', 'x.json').segments[0].speaker, 'a');
  assert.deepEqual(parseTranscript('1\n00:01:01,500 --> 00:01:02,000\nblade up\n', '1-bell.srt').segments, [{ speaker: 'bell', start: 61.5, end: 62, text: 'blade up' }]);
  assert.deepEqual(parseTranscript('WEBVTT\n\n00:01.200 --> 00:01.800\n<v bee>nano</v>\n', 'x.vtt').segments, [{ speaker: 'bee', start: 1.2, end: 1.8, text: 'nano' }]);
  assert.throws(() => parseTranscript('hello', 'x.txt'), /JSON, SRT or VTT/);
});

test('voices are matched to players once each', () => {
  assert.deepEqual(roster, { rook: 'Rook', quill: 'Quill', 'sable tooth': 'Sable', mira_k: 'Mira', 'bell.ow': 'Bell' });
  assert.equal(matchRoster(['zzzz'], log).zzzz, null);
});
