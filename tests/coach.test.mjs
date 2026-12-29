import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JOBS, RULES, coach } from '../site/coach/coach.js';
import { heardParts } from '../site/coach/drill.js';
import { buildCharge } from '../site/room/charge.js';
import { DEMO_LAG, demoLog, demoSegments } from '../site/room/demo.js';
import { matchRoster } from '../site/room/import.js';
import { parseLog } from '../site/room/log.js';

const segments = demoSegments(), log = parseLog(demoLog());
const game = { log, charge: buildCharge(log), roster: matchRoster([...new Set(segments.map(s => s.speaker))], log), team: 'Harbor', offset: -DEMO_LAG };
const withLog = coach({ segments, game }), alone = coach({ segments });
const say = (speaker, start, text) => ({ speaker, start, end: start + 1.5, text });

test('without a log, the fights heard are fights that happened', () => {
  assert.equal(withLog.fights.length, 9);
  const real = f => withLog.fights.find(r => f.from < r.to + 12 && f.to > r.from - 12);
  assert.ok(alone.fights.length >= 7 && alone.fights.every(real));
  // A result is only given when the team said it, and it is never the wrong way round here.
  for (const f of alone.fights) if (f.won !== null) assert.equal(f.won, real(f).won, `fight ${f.number}`);
  assert.ok(alone.fights.some(f => f.won === null));
});

test('everyone gets a job with the count behind it, and the words that would do it', () => {
  for (const r of [withLog, alone]) for (const { job } of r.players) if (job) {
    assert.ok(job.n >= 2 && job.hits === job.bits.filter(Boolean).length && job.say && JOBS[job.key]);
    assert.ok(job.hits / job.n < RULES.clear);
  }
  assert.ok(withLog.players.every(p => p.job));
  assert.ok(!JSON.stringify(withLog).match(/score|rating|rank/i));
});

test('every quote is something that player really said, at that second', () => {
  const check = q => { if (q) assert.ok(segments.some(s => s.speaker === q.voice && s.text === q.text && Math.abs(s.start - q.from) < .02), q.text); };
  for (const r of [withLog, alone]) {
    for (const f of r.fights) Object.values(f.parts).forEach(check);
    for (const p of r.players) { check(p.keep?.quote); check(p.job?.missed?.quote); }
    r.setups.forEach(check); check(r.best?.quote); r.loop.open.forEach(o => check(o.quote));
  }
});

test('a fight set up needs an early call, a teammate, and a good result', () => {
  for (const s of withLog.setups) {
    assert.ok(s.lead >= RULES.early && s.followed);
    assert.equal(withLog.fights.find(f => f.number === s.fight).won, true);
  }
});

test('a job stays until it is a habit, then the next one starts', () => {
  const held = coach({ segments, past: [alone] });
  for (const p of alone.players.filter(p => p.job)) {
    const now = held.players.find(x => x.voice === p.voice);
    assert.ok(now.job.key === p.job.key ? now.job.kept && now.job.n <= RULES.window : now.finished?.key === p.job.key);
  }
  // Rook now names the moment every time.
  const better = segments.map(s => s.speaker === 'rook' && s.text.length > 25 ? { ...s, text: `${s.text} Wait for my call.` } : s);
  let past = [alone];
  for (let i = 0; i < 2; i++) past.push(coach({ segments: better, past }));
  assert.ok(past.some(r => r.players.find(p => p.voice === 'rook').finished?.key === 'when'));
  assert.notEqual(past.at(-1).players.find(p => p.voice === 'rook').job?.key, 'when');
});

test('an answer can be a word, a plan of your own, or silence that is counted', () => {
  const fight = t => [say('a', t, 'Go go.'), say('b', t + 2, 'Ana, Ana.'), say('a', t + 5, 'Genji one.')];
  const lines = [say('a', 10, 'We play main, wait for the shatter.'), say('b', 13, 'Copy.'), ...fight(25), say('a', 60, 'We play main, wait for the shatter.'), ...fight(80)];
  assert.deepEqual([coach({ segments: lines }).loop.answered, coach({ segments: lines }).loop.open.length], [1, 1]);
});

// One short fight at the given second, called by two people.
const clash = t => [say('a', t, 'Go go.'), say('b', t + 2, 'Ana low.'), say('a', t + 5, 'Genji one.')];
const heard = (...after) => coach({ segments: [...clash(20), ...after.map((text, i) => say('a', 28 + i * 2, text))] }).fights[0].won;

test('a result is only taken from words that say one', () => {
  assert.equal(heard("I'm dead.", 'Nice, we won that.'), true);
  assert.equal(heard('We won, my bad on the ult though.'), true);
  assert.equal(heard("It's lost, reset."), false);
  for (const line of ['Nice try guys.', 'GG, we never had a chance.', "Let's go main next.", 'Ana is free.', "That's a huge ult they have.", 'Nobody touch point, wait.']) assert.equal(heard(line), null, line);
  assert.equal(heard('Nice.', 'Regroup.'), null);
});

test('a hero is only yours when you say it is, and the coach never targets a teammate', () => {
  const r = coach({ segments: [say('kiri', 5, "I'm watching blade."), say('ana', 8, "I'm scared of shatter."), say('ana', 10, 'Nano on you.'), say('tank', 12, 'Ana, nano me when I swing.'), say('kiri', 14, 'I have kitsune.'), ...clash(30).map(s => ({ ...s, text: s.text.replace('Ana', 'Cass') }))] });
  assert.equal(r.players.find(p => p.who === 'kiri').hero, 'Kiriko');
  assert.notEqual(r.players.find(p => p.who === 'ana').hero, 'Reinhardt');
  assert.ok(!r.theirs.includes('Ana'));
});

test('your own kill is not a teammate following you', () => {
  for (const s of withLog.setups) assert.notEqual(s.followed.who, s.who);
});

test('the coach never puts its own words in a player\'s mouth', () => {
  for (const r of [withLog, alone]) for (const { clip } of r.script) if (clip) assert.ok(clip.voice === null ? clip.text === '' && clip.voices.length > 2 : segments.some(s => s.speaker === clip.voice && s.text === clip.text));
});

test('old or broken reports are skipped, and a job that never comes up is let go', () => {
  assert.ok(coach({ segments, past: [null, {}, { players: null }, { players: [], team: null }] }).fights.length);
  const stuck = { ...alone, players: alone.players.map(p => p.voice === 'rook' ? { ...p, job: { key: 'own', kept: true, here: { hits: 0, n: 0 } } } : p) };
  assert.notEqual(coach({ segments, past: [stuck] }).players.find(p => p.voice === 'rook').job.key, 'own');
});

test('a finished habit is announced once', () => {
  const better = segments.map(s => s.speaker === 'rook' && s.text.length > 25 ? { ...s, text: `${s.text} Wait for my call.` } : s), past = [alone];
  for (let i = 0; i < 5; i++) past.push(coach({ segments: better, past }));
  assert.equal(past.filter(r => r.players.find(p => p.voice === 'rook').finished?.key === 'when').length, 1);
});

test('a player whose name is a common word is not blamed for silence', () => {
  const lines = [20, 60, 100].flatMap(t => [say('a', t, 'We play main when Rein swings.'), ...clash(t + 12)]);
  const r = coach({ segments: [...lines, say('Main', 3, 'Hello.')] });
  assert.equal(r.players.find(p => p.voice === 'Main').bits.answer, undefined);
});

test('nothing said, or nothing like a fight, is not made into a debrief', () => {
  for (const s of [[], [say('a', 5, 'Hey, can you hear me?'), say('b', 60, 'Yeah.')]]) {
    const r = coach({ segments: s });
    assert.deepEqual([r.fights.length, r.best, r.fix, r.players.filter(p => p.job).length, r.script.length], [0, null, null, 0, 1]);
  }
});

test('your turn hears all four parts, typed or spoken without commas', () => {
  const teams = { ours: ['Winston', 'Sojourn', 'Kiriko'], theirs: ['Reinhardt', 'Ana', 'Genji'] };
  assert.deepEqual(heardParts('overclock first we play main when Rein swings we go and if they nano we back out', teams), ['what', 'when', 'where', 'if']);
  assert.deepEqual(heardParts("Let's hold high ground.", teams), ['where']);
  assert.deepEqual(heardParts('', teams), []);
});

test('fights outside the recorded stretch are not held against anyone, and a sentence split by a breath is one line', () => {
  const part = coach({ segments: segments.filter(s => s.start > 90 && s.start < 350), game, span: { from: 90, to: 350 } });
  assert.deepEqual(part.fights.map(f => f.number), [1, 2, 3, 4, 5]);
  const split = segments.flatMap(s => s.text === 'If Quill dies we back out.' ? [{ ...s, end: s.start + 1, text: 'If quill dies,' }, { ...s, start: s.start + 1.4, text: 'we back out.' }] : [s]);
  assert.ok(coach({ segments: split, game }).fights[2].parts.if.text.endsWith('we back out.'));
});
