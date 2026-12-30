import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { MEASURES } from '../../site/coach/measures.js';
import { demoLog, demoSegments } from '../../site/room/demo.js';
import { coachAgain, coachMap } from '../coach.mjs';
import { fileOf, mapsOf, meText } from '../player.mjs';
import { serve } from '../server.mjs';
import { Recording } from '../session.mjs';
import { Store } from '../store.mjs';

const VOICES = ['rook', 'quill', 'sable tooth', 'mira_k', 'bell.ow'], temp = () => mkdtempSync(join(tmpdir(), 'voice-stat-'));
// One made-up scrim of a few maps, already written down.
function scrim(store, day, guildId = 'team', maps = 2, names = VOICES, users = ['0', '1', '2', '3', '4'], says = [0, 1, 2, 3, 4]) {
  const session = store.create('Scrim', new Date(`2026-01-${String(day).padStart(2, '0')}T20:00:00Z`), guildId);
  session.tracks = names.map((name, i) => ({ file: `${i + 1}.ogg`, name, userId: users[i] }));
  session.maps = Array.from({ length: maps }, (_, i) => ({ n: i + 1, from: i * 700, to: (i + 1) * 700 }));
  store.save(session);
  for (const { n, from } of session.maps) { store.saveMap(session.id, n, { speakers: names.map((name, i) => ({ name, segments: demoSegments().filter(s => s.speaker === VOICES[says[i]]).map(s => ({ ...s, start: from + s.start, end: from + s.end })) })) }); coachMap(store, session, n); }
  return store.get(session.id);
}

test('every map is kept once, also when it is coached again', () => {
  const store = new Store(temp()), a = scrim(store, 1), b = scrim(store, 2), before = mapsOf(store, 'team', '0');
  assert.deepEqual(before.map(m => m.id), [`${a.id}-1`, `${a.id}-2`, `${b.id}-1`, `${b.id}-2`]);
  assert.equal(before[1].at, '2026-01-01T20:11:40.000Z');
  // The second map starts at zero again, on its own time.
  assert.deepEqual([before[1].clock.start, before[1].clock.end], ['2026-01-01T20:11:40.000Z', '2026-01-01T20:23:20.000Z']);
  assert.deepEqual(before[1].clock.fights, before[0].clock.fights);
  coachMap(store, a, 1); coachMap(store, a, 2);
  assert.deepEqual(mapsOf(store, 'team', '0'), before);
  // The coach's own job is the objective, and the map it was picked on is marked.
  const job = store.report(a.id, 1).players.find(p => p.voice === 'rook').job;
  assert.deepEqual([before[0].picked, before[0].job.title, before[0].job.say], [true, job.title, job.say]);
  assert.deepEqual(before[0].counts[before[0].job.id], { n: job.here.n, hit: job.here.hits });
});

test('nobody gets another player or another team', () => {
  const store = new Store(temp()); scrim(store, 1); scrim(store, 2, 'others', 1);
  assert.deepEqual([mapsOf(store, 'team', '0').length, mapsOf(store, 'others', '0').length, mapsOf(store, 'team', '9').length, mapsOf(store, null, '0').length], [2, 1, 0, 0]);
  const file = JSON.parse(fileOf('rook', mapsOf(store, 'team', '0')));
  assert.deepEqual([file.format, file.version, file.player], ['voice-stat-player', 1, 'rook']);
  // A teammate is quoted only where the line is the evidence: a call to answer, an answer, or the caller who was talked over.
  for (const m of file.maps) for (const [id, lines] of Object.entries(m.lines)) for (const l of lines) if (l.by !== 'rook' && l.by) assert.ok(['answer'].includes(id), `${id}: ${l.text}`);
  assert.ok(!JSON.stringify(file).includes('userId'));
});

test('forget takes the counts and the quotes, and nobody else loses a count', () => {
  const store = new Store(temp()), s = scrim(store, 1), had = u => mapsOf(store, 'team', u), quotes = u => JSON.stringify(had(u).map(m => m.lines));
  const quill = had('1'), rook = had('0');
  assert.ok(quotes('1').includes('"by":"rook"'));
  coachAgain(store, store.forget('0'));
  assert.deepEqual(had('0'), []);
  assert.ok(!quotes('1').includes('"by":"rook"') && !JSON.stringify(store.counts(s.id, 1)).includes(rook[0].lines.plan[0].text));
  assert.deepEqual(had('1').map(m => m.counts), quill.map(m => m.counts));
  assert.deepEqual(had('1').map(m => m.lines.answer.map(l => l.hit)), quill.map(m => m.lines.answer.map(l => l.hit)));
  // The job is the one in the changed debrief.
  assert.equal(had('1')[0].job?.title, store.report(s.id, 1).players.find(p => p.voice === 'quill').job?.title);
  coachAgain(store, store.forget('1'));
  assert.deepEqual([had('1').length, had('2').length], [0, 2]);
});

test('talk that is no map leaves no counts', () => {
  const store = new Store(temp()), s = scrim(store, 1, 'team', 1);
  s.maps.push({ n: 2, from: 700, to: null }); store.save(s);
  store.saveMap(s.id, 2, { speakers: [{ name: 'rook', segments: [{ start: 705, end: 707, text: 'Good games.' }] }] });
  assert.equal(coachMap(store, s, 2), null);
  assert.deepEqual([store.counts(s.id, 2), mapsOf(store, 'team', '0').length], [null, 1]);
});

test('the counts never leave through the server', async t => {
  const store = new Store(temp()), s = scrim(store, 1, 'team', 1), server = await serve({ store, site: temp(), port: 0, homeNetwork: false });
  t.after(() => server.close());
  const ask = path => new Promise((done, fail) => request({ port: server.address().port, path, host: '127.0.0.1' }, res => { let body = ''; res.on('data', d => { body += d; }).on('end', () => done({ code: res.statusCode, body })); }).on('error', fail).end());
  const base = `/bot/${store.key}/${s.id}`;
  assert.ok(store.counts(s.id, 1));
  for (const path of ['/counts-1.json', '/coach/counts-1.json', '/coach/..%2Fcounts-1.json', '/voice/counts-1.json', '/counts/1.json']) assert.equal((await ask(base + path)).code, 404, path);
  assert.ok(!(await ask(base)).body.includes('counts'));
});

const map = (i, hit, n, job, picked = false) => ({ id: `${100 + i}`, at: new Date(Date.UTC(2026, 0, 1 + i, 20)).toISOString(), fights: 10, counts: { answer: { hit, n } }, job: { id: job, title: job === 'answer' ? 'Answer when you are named' : 'Say plan B', say: 'Got it.' }, picked });
test('the answer to /scrim me says where you stand in plain words', () => {
  const old = Array.from({ length: 10 }, (_, i) => map(i, 1, 4, 'if')), pick = map(10, 0, 10, 'answer', true), run = (n, hit) => Array.from({ length: n }, (_, i) => map(11 + i, hit, 4, 'answer'));
  assert.match(meText([]), /Nothing here yet/);
  assert.match(meText([pick, ...run(3, 2)]), /^\*\*Your objective: Answer when you are named\*\*\n\*\*6 of 12\*\* so far\. 28 more chances, over at least 1 more evening, until your starting number is set\.\n.*8 seconds.*\nSay this: “Got it\.”/);
  assert.match(meText([pick, ...run(5, 2)]), /\*\*10 of 20\*\* so far\. 20 more chances until your starting number is set\./);
  assert.match(meText([...old, pick]), /Before: 10 of 40\. Now: \*\*no chances yet\*\*\. 40 more chances, over at least 4 more evenings, until the next check\./);
  assert.match(meText([...old, pick, ...run(10, 4)]), /\*\*Improved\.\*\* Before: 10 of 40\. Now: \*\*40 of 40\*\*\./);
  assert.match(meText([...old, pick, ...run(10, 1)]), /No clear change so far\.\*\* .* 40 more chances until the next check\./);
  const moved = [...old, pick, ...run(10, 4), ...Array.from({ length: 12 }, (_, i) => map(21 + i, 4, 4, 'if', i === 0))];
  assert.match(meText(moved), /\*\*Earlier\*\*\nAnswer when you are named: improved, 10 of 40 to 40 of 40\. It stuck\./);
  for (const m of [[], [pick], moved]) assert.ok(meText(m).length < 2000 && !/score|rank|percent|undefined|null/.test(meText(m)));
});

test('enough chances from one evening ask for evenings, not for chances', () => {
  const night = Array.from({ length: 3 }, (_, i) => ({ ...map(0, 5, 15, 'when'), id: `a${i}`, at: new Date(Date.UTC(2026, 0, 2, 20, i * 25)).toISOString() }));
  assert.match(meText([map(-3, 0, 10, 'answer', true), ...night.map(m => ({ ...m, job: map(0, 0, 0, 'answer').job }))]), /\*\*15 of 45\*\* so far\. 3 more evenings until your starting number is set\./);
});

test('a job belongs to the player, not to the name they had that evening', () => {
  const store = new Store(temp()), names = (a, b) => [a, b, ...VOICES.slice(2)], jobs = u => mapsOf(store, 'team', u).map(m => [m.job?.id, m.picked, m.me]);
  // The same two players press Agree in the other order, then one of them takes a new name.
  scrim(store, 1, 'team', 1, names('Rook', 'Rook 2'));
  scrim(store, 2, 'team', 1, names('Rook', 'Rook 2'), ['1', '0', '2', '3', '4'], [1, 0, 2, 3, 4]);
  scrim(store, 3, 'team', 1, names('newname', 'Rook'));
  for (const u of ['0', '1']) assert.deepEqual(jobs(u).map(j => j.slice(0, 2)), [[jobs(u)[0][0], true], [jobs(u)[0][0], false], [jobs(u)[0][0], false]], u);
  assert.notEqual(jobs('0')[0][0], jobs('1')[0][0]);
  assert.deepEqual(jobs('0').map(j => j[2]), ['Rook', 'Rook 2', 'newname']);
});

test('when someone else takes an evening back, your job and the map it began on stay', () => {
  const store = new Store(temp()), a = scrim(store, 1); scrim(store, 2);
  const jobs = u => mapsOf(store, 'team', u).map(m => [m.job, m.picked]), before = ['1', '2', '3', '4'].map(jobs);
  store.dropTrack(a, '0'); coachAgain(store, [a]);
  assert.deepEqual(['1', '2', '3', '4'].map(jobs), before);
  for (const { n } of a.maps) for (const p of store.report(a.id, n).players) assert.equal(p.job?.title, mapsOf(store, 'team', String(VOICES.indexOf(p.voice))).find(m => m.id === `${a.id}-${n}`).job?.title);
});

test('the bot knows if everyone on the call was recorded', () => {
  const time = { now: 0 }, store = new Store(temp()), rec = new Recording({ store, channel: 'x', guildId: 'g', receiver: { subscribe: () => ({ on() { return this; }, once() { return this; }, destroy() {} }) }, manual: 0, now: () => time.now });
  const at = (now, ...ids) => { time.now = now; rec.here(ids); };
  at(5, '1', '2'); // They have not pressed Agree yet.
  rec.agree('1', 'a'); rec.agree('2', 'b');
  at(200, '1', '2'); time.now = 700;
  assert.equal(rec.cut().full, true);
  at(900, '1', '2', '3'); at(1000, '1', '2'); time.now = 1400;
  assert.equal(rec.cut().full, false);
  time.now = 2100;
  assert.equal(rec.cut().full, false); // Nobody looked.
  rec.decline('2');
  assert.ok(store.get(rec.session.id).maps.every(m => !m.full)); // Their answers are gone now.
});

test('a very long history loses old quotes before it gets too big for Discord', () => {
  const store = new Store(temp()); scrim(store, 1, 'team', 1);
  const [one] = mapsOf(store, 'team', '0'), size = Buffer.byteLength(JSON.stringify(one)), many = Array.from({ length: Math.ceil(9e6 / size) }, (_, i) => ({ ...one, id: `${i}` }));
  const file = JSON.parse(fileOf('rook', many)), began = performance.now();
  fileOf('rook', many);
  assert.ok(performance.now() - began < 1000, 'quick enough to run beside the recorder');
  assert.ok(fileOf('rook', many).length <= 8e6 && file.maps.length === many.length);
  assert.ok(!Object.keys(file.maps[0].lines).length && Object.keys(file.maps.at(-1).lines).length && file.maps[0].counts.plan);
});

test('with the game log, the kept counts include what only the log knows', () => {
  const folder = temp(), logs = temp(), store = new Store(folder, logs), session = store.create('Scrim', new Date(Date.now() - 700_000), 'team');
  session.tracks = VOICES.map((name, i) => ({ file: `${i + 1}.ogg`, name, userId: String(i) })); session.maps = [{ n: 1, from: 0, to: null }]; store.save(session);
  store.saveMap(session.id, 1, { speakers: VOICES.map(name => ({ name, segments: demoSegments().filter(s => s.speaker === name) })) });
  writeFileSync(join(logs, 'Log.txt'), demoLog());
  assert.equal(coachMap(store, session, 1).source, 'log');
  const [m] = mapsOf(store, 'team', '0');
  assert.ok(m.map === 'Ilios' && m.hero === 'Winston' && Object.keys(m.counts).some(id => MEASURES[id].log) && m.counts.first.n === 9);
});
