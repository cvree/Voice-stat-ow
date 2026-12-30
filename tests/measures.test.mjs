import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JOBS, coach } from '../site/coach/coach.js';
import { MEASURES, measure, measureOf, median, playerFile, records } from '../site/coach/measures.js';
import { buildCharge } from '../site/room/charge.js';
import { DEMO_LAG, demoLog, demoSegments } from '../site/room/demo.js';
import { matchRoster } from '../site/room/import.js';
import { parseLog } from '../site/room/log.js';

const segments = demoSegments(), log = parseLog(demoLog());
const game = { log, charge: buildCharge(log), roster: matchRoster([...new Set(segments.map(s => s.speaker))], log), team: 'Harbor', offset: -DEMO_LAG };
const withLog = measure({ segments, game }), alone = measure({ segments, full: true });
const say = (speaker, start, text, long = 1.5) => ({ speaker, start, end: start + long, text });
// Two people calling short things at once is a fight, without a log.
const clash = t => [say('a', t, 'Go go.'), say('b', t + 2, 'Ana low.'), say('a', t + 5, 'Genji one.')];
const read = (lines, who, more = {}) => measure({ segments: lines, full: true, ...more }).find(p => p.voice === who);

test('every count adds up, has its lines, and is never a zero of zero', () => {
  for (const set of [withLog, alone]) for (const p of set) for (const [id, c] of Object.entries(p.counts)) {
    assert.ok(MEASURES[id]?.unit === 'count', id);
    assert.ok(c.n > 0 && c.hit <= c.n, id);
    const lines = p.lines[id] || [];
    assert.equal(lines.filter(l => l.hit).length, c.hit, id);
    if (!/^(mix|repeats)/.test(id)) assert.equal(lines.length, c.n, id);
    for (const l of lines) for (const q of [l, l.to]) if (q?.text) assert.ok(segments.some(s => s.speaker === q.by && s.text === q.text && Math.abs(s.start - q.t) < .11), q.text);
  }
  for (const [id, m] of Object.entries(MEASURES)) { assert.ok(m.title && m.does && m.chance && ['more', 'less', null].includes(m.better), id); if (m.unit === 'seconds') assert.ok(m.times); }
});

test('the coach and the player page count the same chances', () => {
  for (const [set, g] of [[withLog, game], [alone, null]]) for (const p of coach({ segments, game: g }).players) for (const key of Object.keys(JOBS)) {
    const bits = p.bits[key], c = set.find(x => x.voice === p.voice).counts[measureOf(key)];
    assert.deepEqual(c, bits && { n: bits.length, hit: bits.filter(Boolean).length }, `${p.voice} ${key}`);
  }
});

test('what only the log can know is left out without one', () => {
  for (const p of alone) for (const id of Object.keys(p.counts)) assert.ok(!MEASURES[id].log, id);
  const all = id => withLog.reduce((t, p) => ({ n: t.n + (p.counts[id]?.n || 0), hit: t.hit + (p.counts[id]?.hit || 0) }), { n: 0, hit: 0 });
  const ours = log.fights.flatMap(f => f.kills).filter(k => k.victim.team === 'Harbor');
  assert.equal(all('trade').n, ours.length);
  assert.equal(all('first').hit, log.fights.filter(f => f.kills[0].victim.team === 'Harbor').length);
  assert.ok(all('happened').hit > 0 && all('track').n > 20);
});

const plan = 'Kiriko, we play main, and when Rein swings we go.';
test('answering: a word, late, as a joke, or no time to', () => {
  const at = (...lines) => read([say('kiri', 1, 'I have kitsune.'), say('a', 20, plan), ...lines, ...clash(45)], 'kiri').counts.answer;
  assert.deepEqual(at(say('kiri', 23, 'Copy.')), { n: 1, hit: 1 });
  assert.deepEqual(at(), { n: 1, hit: 0 });
  assert.deepEqual(at(say('kiri', 33, 'Copy.')), { n: 1, hit: 0 });
  const p = read([say('kiri', 1, 'I have kitsune.'), say('a', 20, plan), say('kiri', 23, 'Copy.'), ...clash(45)], 'kiri');
  assert.deepEqual([p.times.answer, median(p.times.answer), median([])], [[1.5], 1.5, null]);
  assert.equal(p.lines.answer[0].to.text, plan);
  // Named one second before it starts.
  assert.equal(read([say('kiri', 1, 'I have kitsune.'), say('a', 43, plan), ...clash(45)], 'kiri').counts.answer, undefined);
  // Said as a joke.
  assert.equal(read([say('kiri', 1, 'I have kitsune.'), say('a', 20, `${plan} Just kidding.`), ...clash(45)], 'kiri').counts.answer, undefined);
});

test('two callers: an answer to either is an answer, and a bare "copy" belongs to the last one', () => {
  const lines = [say('kiri', 1, 'I have kitsune.'), say('a', 20, plan), say('c', 30, 'Kiriko, we hold high ground, kill Ana first.'), say('kiri', 33, 'Copy.'), ...clash(45)];
  assert.deepEqual(read(lines, 'kiri').counts.answer, { n: 1, hit: 1 });
  assert.deepEqual(read(lines, 'c').counts.answered, { n: 1, hit: 1 });
  const close = lines.map(s => s.speaker === 'c' ? { ...s, start: 22, end: 23.5 } : s.text === 'Copy.' ? { ...s, start: 25, end: 26 } : s);
  assert.equal(read(close, 'a').counts.answered, undefined);
  assert.deepEqual(read(close, 'c').counts.answered, { n: 1, hit: 1 });
});

test('nobody answers their own call', () => {
  assert.deepEqual(read([say('a', 20, plan), say('a', 23, 'Copy.'), ...clash(45)], 'a').counts.answered, { n: 1, hit: 0 });
});

test('a plan is held against the main caller only, and what others said counts for it', () => {
  const lines = [say('a', 20, 'We play main, and when Rein swings we go.'), say('c', 23, 'Copy, on my call.'), say('c', 28, 'If they nano we back out.'), ...clash(45)];
  assert.deepEqual(read(lines, 'a').counts.plan, { n: 1, hit: 1 });
  assert.equal(read(lines, 'c').counts.plan, undefined);
});

test('after a lost fight: called, covered by a teammate, or nobody', () => {
  const lost = [say('a', 5, 'We play main, and when Rein swings we go.'), ...clash(20), say('b', 28, "It's lost.")];
  const p = read([...lost, say('a', 45, 'We hold high ground, kill Ana first.'), ...clash(70)], 'a');
  assert.deepEqual([p.counts.next, p.times.next.length], [{ n: 1, hit: 1 }, 1]);
  const covered = [...lost, say('b', 45, 'We hold high ground, kill Ana first.'), ...clash(70)];
  assert.equal(read(covered, 'a').counts.next, undefined);
  const nobody = [...lost, ...clash(70)];
  assert.deepEqual(read(nobody, 'a').counts.next, { n: 1, hit: 0 });
  assert.equal(read(nobody, 'b').counts.next, undefined); // Never calls plans, so was not asked to.
  assert.equal(read([...lost.slice(0, -1), say('b', 28, 'We won that.'), ...clash(70)], 'a').counts.next, undefined);
});

test('repeating yourself is the same call, soon, with no answer in between', () => {
  const twice = (...between) => read([say('a', 10, 'Kill Ana first.'), ...between, say('a', 20, 'Kill Ana.'), ...clash(60)], 'a').counts.repeats.hit;
  assert.equal(twice(), 1);
  assert.equal(twice(say('b', 13, 'Copy.')), 0);
  assert.equal(read([say('a', 10, 'Kill Ana first.'), say('a', 12.5, 'Ana, Ana.'), ...clash(60)], 'a').counts.repeats.hit, 0); // One breath.
  assert.equal(read([say('a', 10, 'Kill Ana first.'), say('a', 28, 'Kill Ana.'), ...clash(60)], 'a').counts.repeats.hit, 0);
  assert.equal(read([say('a', 10, 'Blade is fifty.'), say('a', 20, 'Blade is eighty.'), ...clash(60)], 'a').counts.repeats.hit, 0); // News.
});

test('talking over the caller: only if they were first, and never for a warning', () => {
  const start = (text, at) => read([say('a', 20, 'We play main, and when Rein swings we go.'), say('a', 45, 'Go go, on Ana, on Ana.', 3), say('b', at, text, 2.5), say('a', 49, 'Genji one.')], 'b').counts.over;
  assert.deepEqual(start('I think we should push left.', 46), { n: 1, hit: 1 });
  assert.deepEqual(start('I think we should push left.', 44.5), { n: 1, hit: 0 });
  assert.deepEqual(start('Help me, behind us.', 46), { n: 1, hit: 0 });
});

test('someone who came late or left has no chances in fights they were not there for', () => {
  const fights = [20, 60, 100, 140, 180].flatMap(t => [say('a', t - 12, 'We play main, and when Rein swings we go.'), ...clash(t)]);
  assert.equal(read([...fights, say('sub', 165, 'I have beat.'), say('sub', 185, 'Rein, Rein.')], 'sub').fights, 1);
  assert.equal(read([say('sub', 5, 'I have beat.'), say('sub', 62, 'Rein, Rein.'), ...fights], 'sub').fights, 2);
  assert.equal(read([say('sub', 45, 'I have beat.'), say('sub', 150, 'Rein, Rein.'), ...fights], 'sub').fights, 5); // Quiet is not away.
});

/* ---------- With a small log ---------- */
const row = line => { const s = Math.floor(Number(line.split(',')[1])); return `[00:${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}] ,${line}`; };
const A1 = 'A,a,Winston', A2 = 'A,kiri,Kiriko', B1 = 'B,b1,Ana', B2 = 'B,b2,Genji', kill = (t, a, b) => `kill,${t},${a},${b},Primary Fire,1,0,0`, ult = (t, who, type = 'start') => `ultimate_${type},${t},${who},0,1`;
function small(rows, lines, speakers = ['a', 'kiri']) {
  const l = parseLog(['match_start,0,Ilios,Control,A,B', 'round_start,0,1,0,0,0,0', ...[A1, A2, B1, B2].map(p => `hero_spawn,0,${p},0,0`), ...rows].map(row).join('\n'));
  return measure({ segments: lines, game: { log: l, charge: buildCharge(l), roster: Object.fromEntries(speakers.map(s => [s, s])), team: 'A', offset: 0 } });
}
const one = (set, voice) => set.find(p => p.voice === voice);

test('doing it is an answer, and nobody answers while dead', () => {
  const call = say('a', 40, 'Next fight we use kitsune, then kill Ana first.'), rows = [ult(30, A2, 'charged'), ult(60, A2), kill(62, A1, B1)];
  const did = one(small(rows, [say('kiri', 5, 'Hey.'), call]), 'kiri');
  assert.deepEqual([did.counts.answer, did.times.answer], [{ n: 1, hit: 1 }, undefined]);
  assert.deepEqual(one(small([rows[0], rows[2]], [say('kiri', 5, 'Hey.'), call]), 'kiri').counts.answer, { n: 1, hit: 0 });
  assert.equal(one(small([kill(35, B2, A2), kill(62, A1, B1)], [say('kiri', 5, 'Hey.'), call]), 'kiri').counts.answer, undefined);
  // The caller's side of the same thing: the ult was used and the target died.
  assert.deepEqual(one(small(rows, [say('kiri', 5, 'Hey.'), call]), 'a').counts.happened, { n: 2, hit: 2 });
  assert.deepEqual(one(small(rows, [say('kiri', 5, 'Hey.'), call]), 'a').counts.answered, { n: 1, hit: 1 });
});

test('an ult that was to be held, or a plan B, has nothing to happen', () => {
  const p = one(small([kill(62, A1, B1)], [say('kiri', 5, 'Hey.'), say('a', 30, 'Save kitsune.'), say('a', 40, 'If they dive, kitsune first.')]), 'a');
  assert.equal(p.counts.happened, undefined);
});

test('trades and ults held at death are counted at every death, not at the last second', () => {
  const p = one(small([ult(30, A2, 'charged'), kill(60, B2, A2), kill(64, A1, B2)], [say('kiri', 5, 'Hey.'), say('a', 40, 'Hey.')]), 'kiri');
  assert.deepEqual([p.counts.first, p.counts.trade, p.counts.held], [{ n: 1, hit: 1 }, { n: 1, hit: 1 }, { n: 1, hit: 1 }]);
  const late = one(small([ult(59, A2, 'charged'), kill(60, B2, A2), kill(66, A1, B2)], [say('kiri', 5, 'Hey.'), say('a', 40, 'Hey.')]), 'kiri');
  assert.deepEqual([late.counts.trade, late.counts.held], [{ n: 1, hit: 0 }, undefined]);
  assert.equal(one(small([kill(60, A2, A2)], [say('kiri', 5, 'Hey.')]), 'kiri').counts.trade, undefined); // Fell off the map.
});

test('when a teammate is not recorded, nobody is told that no one answered', () => {
  const lines = [say('a', 40, 'We play main, and when Rein swings we go.')], rows = [kill(62, A1, B1)];
  assert.equal(one(small(rows, lines, ['a']), 'a').counts.answered, undefined);
  assert.deepEqual(one(small(rows, [say('kiri', 5, 'Hey.'), ...lines]), 'a').counts.answered, { n: 1, hit: 0 });
});

test('a record is one map in the shape the player page reads', () => {
  const report = coach({ segments, game, map: 'Ilios' }), list = records({ segments, game }, { id: 'x-1', at: '2026-01-01T20:00:00.000Z', end: '2026-01-01T20:11:40.000Z', report }), { record } = list.find(r => r.voice === 'rook');
  assert.deepEqual(Object.keys(record), ['id', 'at', 'clock', 'me', 'map', 'hero', 'fights', 'job', 'picked', 'counts', 'times', 'lines', 'setups']);
  assert.ok(record.map === 'Ilios' && record.me === 'rook' && record.lines.plan.every(l => l.by === record.me) && record.fights === 9 && record.picked && record.counts[record.job.id] && record.job.say);
  assert.deepEqual(JSON.parse(JSON.stringify(record)), record);
  assert.deepEqual(Object.keys(playerFile('rook', [record])), ['format', 'version', 'player', 'made', 'maps']);
  assert.deepEqual([record.clock.start, record.clock.end, record.clock.fights.length], [record.at, '2026-01-01T20:11:40.000Z', 9]);
  assert.ok(record.clock.fights.every(([from, to], i, all) => from <= to && (!i || from > all[i - 1][1])));
  // The next map keeps the job, so it was not used to pick it.
  const next = records({ segments, game }, { id: 'x-2', at: '', report: coach({ segments, game, past: [report] }) }).find(r => r.voice === 'rook').record;
  assert.equal(next.clock, null); // Nobody knows when it was played.
  assert.ok(!next.picked && next.job.id === record.job.id);
});

test('nothing said, or no fight, gives no counts and no error', () => {
  assert.deepEqual(measure({ segments: [] }), []);
  for (const p of measure({ segments: [say('a', 5, 'Hey, can you hear me?')] })) assert.deepEqual(p.counts, {});
});

/* ---------- Faults a reviewer found ---------- */
const reply = text => read([say('kiri', 1, 'I have kitsune.'), say('a', 20, plan), ...(text ? [say('kiri', 23, text)] : []), ...clash(45)], 'kiri').counts.answer;

test('"no" and "one sec" are answers, and laughing takes nothing back', () => {
  for (const text of ['No, not ready.', "No I can't.", "Can't, no suzu.", 'Nope.', 'One sec.', 'Will do.', 'Roger.', 'Understood.', 'Alright.', 'I got you.', 'Haha copy, got it.', 'Lol yeah.', 'Sorry, one sec.']) assert.deepEqual(reply(text), { n: 1, hit: 1 }, text);
  for (const text of ['My game froze.', 'Genji behind.', 'Copy. Just kidding.']) assert.deepEqual(reply(text), { n: 1, hit: 0 }, text);
  const laugh = read([say('a', 20, 'Haha okay, we play main, and when Rein swings we go.'), ...clash(45)], 'a').counts;
  assert.deepEqual([laugh.when, laugh.where], [{ n: 1, hit: 1 }, { n: 1, hit: 1 }]);
  for (const text of ['We play main, jk.', "We play main, I'm joking."]) assert.equal(read([say('a', 20, text), ...clash(45)], 'a').counts.when, undefined, text);
});

test('being mentioned is not being asked', () => {
  const named = (text, who = 'kiri') => read([say(who, 1, 'I have kitsune.'), say('a', 20, text), ...clash(45)], who).counts.answer?.n || 0;
  for (const text of ['Kiriko died, we back up when Rein swings.', 'Nice suzu Kiriko, next one we go main when Rein swings.', 'Kiriko is respawning, we play slow.', 'Good job Kiriko, we play main.', 'I will peel Kiriko, we play main.', 'If Kiriko dies we back out.']) assert.equal(named(text), 0, text);
  for (const text of ['Kiriko, we play main when Rein swings.', 'Kiriko come top, we play main.', 'We play main, can you peek Kiriko.', 'Okay Kiriko and Ana, we hold high ground.', 'Hold high ground Kiriko.', 'I want Kiriko to hold high ground.']) assert.equal(named(text), 1, text);
  assert.equal(named('We play main when Rein swings, we go ace.', 'Ace'), 0);
  assert.equal(named('Ace, we play main when Rein swings.', 'Ace'), 1);
});

test('a first word two players share names neither of them', () => {
  const lines = [say('Rook', 2, 'Hello there.'), say('Rook 2', 5, 'Hello there.'), say('a', 25, 'Rook, we play main, and when Rein swings we go.'), say('Rook', 27, 'Copy.'), ...clash(45)];
  for (const who of ['Rook', 'Rook 2']) assert.equal(read(lines, who).counts.answer, undefined);
  assert.deepEqual(read(lines.filter(l => l.speaker !== 'Rook 2'), 'Rook').counts.answer, { n: 1, hit: 1 });
});

test('without a log, "nobody answered" needs everyone to be recorded', () => {
  const lines = [say('a', 20, plan), ...clash(45)];
  assert.equal(read(lines, 'a', { full: false }).counts.answered, undefined);
  assert.equal(measure({ segments: lines }).find(p => p.voice === 'a').counts.answered, undefined);
  assert.deepEqual(read(lines, 'a').counts.answered, { n: 1, hit: 0 });
});

test('a debrief that is made again can keep the jobs it gave out', () => {
  const first = coach({ segments }), job = p => p.job && { key: p.job.key, picked: !p.job.kept }, less = segments.filter(s => s.speaker !== 'rook');
  const jobs = Object.fromEntries(first.players.map(p => [p.voice, job(p)])), again = coach({ segments: less, jobs });
  for (const p of again.players) assert.deepEqual(job(p), jobs[p.voice], p.voice);
  assert.equal(coach({ segments, jobs: { rook: null } }).players.find(p => p.voice === 'rook').job, null);
});

test('the next job is announced without calling the last one a habit', () => {
  const better = segments.map(s => s.speaker === 'rook' && s.text.length > 25 ? { ...s, text: `${s.text} Wait for my call.` } : s), past = [coach({ segments })];
  for (let i = 0; i < 3; i++) past.push(coach({ segments: better, past }));
  const said = past.flatMap(r => r.script).map(p => p.say || '');
  assert.ok(said.some(s => /^rook, time for the next job\. Say what you wait for: \w+ of the last \w+\.$/.test(s)) && !said.some(s => /habit/.test(s)));
});
