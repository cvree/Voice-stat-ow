import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { DEMO_LAG, demoLog, demoSegments } from '../../site/room/demo.js';
import { coachAgain, coachMap, debriefText, gameFor, joinMaps, linesOf, maySpeak, pastFor, unwritten, writeMap } from '../coach.mjs';
import { Progress } from '../progress.mjs';
import { serve } from '../server.mjs';
import { Recording } from '../session.mjs';
import { Speaker } from '../speaker.mjs';
import { Store } from '../store.mjs';

const temp = () => mkdtempSync(join(tmpdir(), 'voice-stat-'));
const speech = Buffer.from([0xf8, 1, 2, 3]);
const VOICES = ['rook', 'quill', 'sable tooth', 'mira_k', 'bell.ow'];
class Receiver {
  streams = new Map();
  subscribe(id) { const s = new EventEmitter(); s.destroy = () => { this.streams.delete(id); s.emit('close'); }; this.streams.set(id, s); return s; }
  speak(id) { this.streams.get(id)?.emit('data', speech); }
}
// Five made-up players in one recording, with a clock the test moves.
function scrim(store = new Store(temp(), temp()), guildId = 'team') {
  const time = { now: 0 }, receiver = new Receiver();
  const rec = new Recording({ store, channel: 'Scrim', guildId, receiver, manual: 0, now: () => time.now });
  VOICES.forEach((name, i) => rec.agree(String(i), name));
  const talk = () => VOICES.forEach((_, i) => receiver.speak(String(i)));
  return { store, time, rec, talk, id: rec.session.id };
}
// Stands in for tools/transcribe.py: the demo's lines, said again from a given second.
const written = (from = 0, names = VOICES) => ({ format: 'voice-stat-comms', version: 1, model: 'x', speakers: names.map(name => ({ name, segments: demoSegments().filter(s => s.speaker === name).map(({ start, end, text }) => ({ start: from + start, end: from + end, text })) })) });
const fake = (store, id, comms) => async job => { writeFileSync(join(job.folder, job.out), JSON.stringify(comms(job))); };

test('a map is cut out of a running recording, and the files hold everything up to that second', () => {
  const { store, time, rec, talk, id } = scrim();
  time.now = 30; talk();
  assert.equal(rec.cut(), null); // Nobody plays a map in half a minute.
  time.now = 700; talk();
  assert.deepEqual(rec.cut(), { n: 1, from: 0, to: 700, full: false });
  assert.equal(rec.live.get('0').track.ogg.lacing.length, 0);
  assert.equal(rec.cut(), null);
  time.now = 1500; talk();
  assert.deepEqual(rec.cut(), { n: 2, from: 700, to: 1500, full: false });
  rec.finish();
  assert.deepEqual(store.get(id).maps, [{ n: 1, from: 0, to: 700, full: false }, { n: 2, from: 700, to: 1500, full: false }, { n: 3, from: 1500, to: null, full: false }]);
  assert.equal(store.get(id).guildId, 'team');
});

test('each map is written once, the rest is written at the end, and Fight Room gets one transcript', async () => {
  const { store, time, rec, talk, id } = scrim(), asked = [];
  const comms = job => { asked.push([job.out, job.from, job.to]); return written(job.from, VOICES); };
  time.now = 700; talk(); rec.cut();
  await writeMap({ store, id, n: 1, transcribe: fake(store, id, comms) });
  const report = coachMap(store, store.get(id), 1);
  assert.ok(report.fights.length >= 6 && report.source === 'voice');
  assert.ok(store.report(id, 1).players.some(p => p.job));
  time.now = 1500; talk();
  const session = rec.finish();
  assert.deepEqual(unwritten(store, session).map(m => m.n), [2]);
  await writeMap({ store, id, n: 2, transcribe: fake(store, id, comms) });
  assert.deepEqual(asked, [['map-1.json', 0, 700], ['map-2.json', 700, null]]);
  const all = joinMaps(store, store.get(id));
  assert.deepEqual(all.speakers.map(s => s.name), VOICES);
  assert.equal(linesOf(all).length, 2 * demoSegments().length);
  assert.ok(all.speakers.every(s => s.segments.every((x, i, a) => !i || x.start >= a[i - 1].start)));
});

test('talk after the last map gets no debrief, and neither does silence', () => {
  const { store, time, rec, talk, id } = scrim();
  time.now = 700; talk(); rec.cut(); time.now = 720; talk();
  const session = rec.finish();
  store.saveMap(id, 2, { speakers: [{ name: 'rook', segments: [{ start: 705, end: 707, text: 'Good games, see you tomorrow.' }] }] });
  assert.equal(coachMap(store, session, 2), null);
  assert.equal(store.report(id, 2), null);
  store.saveMap(id, 1, { speakers: [{ name: 'rook', segments: [] }] });
  assert.equal(coachMap(store, session, 1), null);
});

test('the right game log is found by what was said, and a wrong or late one is left alone', () => {
  const segments = demoSegments(), log = { name: 'Log-1.txt', text: demoLog() };
  const find = (files, more = {}) => gameFor({ files, segments, from: 0, to: null, ...more });
  const game = find([{ name: 'Log-0.txt', text: 'not a log' }, log]);
  assert.equal(game.team, 'Harbor');
  assert.ok(Math.abs(game.offset + DEMO_LAG) < 2);
  assert.equal(find([]), null);
  assert.equal(find([log], { from: 5000, to: 6000 }), null); // The log is not from this stretch.
  assert.equal(gameFor({ files: [log], segments: segments.map(s => ({ ...s, speaker: 'zzz' })), from: 0, to: null }), null); // Which team is ours?
});

test('the coach remembers the maps of this team only, oldest first', () => {
  const store = new Store(temp());
  const make = (at, guildId, maps) => { const s = store.create('Scrim', new Date(at), guildId); s.maps = maps.map(n => ({ n, from: 0, to: 700 })); store.save(s); for (const n of maps) store.saveReport(s.id, n, { tag: `${guildId}${at.slice(9, 10)}-${n}` }); return s; };
  make('2026-01-02T10:00:00Z', 'a', [1, 2]); make('2026-01-01T10:00:00Z', 'a', [1]); make('2026-01-03T10:00:00Z', 'b', [1]);
  const last = make('2026-01-04T10:00:00Z', 'a', [1, 2, 3]);
  assert.deepEqual(pastFor(store, last, 3).map(r => r.tag), ['a1-1', 'a2-1', 'a2-2', 'a4-1', 'a4-2']);
  assert.deepEqual(pastFor(store, { ...last, guildId: null }, 3), []);
});

test('someone who takes their voice back is out of every debrief, also the ones that look back', async () => {
  const { store, time, rec, talk, id } = scrim();
  for (const [n, now] of [[1, 700], [2, 1400]]) {
    time.now = now; talk(); rec.cut();
    store.saveMap(id, n, written((n - 1) * 700));
    coachMap(store, store.get(id), n);
    for (const end of ['ogg', 'times.json']) writeFileSync(store.path(id, `coach-${n}.${end}`), 'sound');
  }
  assert.ok(JSON.stringify(store.report(id, 2)).includes('quill'));
  store.sweep(store.get(id));
  assert.ok(store.spoken(id, 1), 'the sweep leaves the coach alone');
  rec.decline('1');
  assert.ok(!store.spoken(id, 1) && !store.report(id, 2) && !existsSync(store.path(id, 'coach-1.times.json')));
  const again = coachAgain(store, [rec.session]);
  assert.deepEqual(again.map(x => x.n), [1, 2]);
  for (const { n, report } of again) {
    assert.ok(report.fights.length);
    assert.deepEqual(report.players.map(p => p.voice).sort(), ['bell.ow', 'mira_k', 'rook', 'sable tooth']);
    assert.ok(!/"(?:who|voice)":"quill"/.test(JSON.stringify([store.map(id, n), store.report(id, n)])));
  }
  rec.finish();
  assert.deepEqual(store.forget('0').map(s => s.id), [id]);
  assert.ok(!store.map(id, 1).speakers.some(s => s.name === 'rook') && !store.report(id, 1));
});

test('lines written down from a voice that was taken back meanwhile are not kept', async () => {
  const { store, time, rec, talk, id } = scrim();
  time.now = 700; talk(); rec.cut();
  await writeMap({ store, id, n: 1, transcribe: async job => { rec.decline('0'); rec.decline('4'); rec.agree('4', 'bell.ow'); await fake(store, id, () => written())(job); } });
  assert.deepEqual(store.map(id, 1).speakers.map(s => s.name), ['quill', 'sable tooth', 'mira_k']);
  assert.deepEqual(rec.session.tracks.map(t => t.file), ['2.ogg', '3.ogg', '4.ogg', '6.ogg']);
  rec.finish();
  time.now = 1500;
  assert.equal(rec.cut(), null); // It is over, so there is no map to end.
});

test('old voice takes the spoken debrief with it, the written one stays', () => {
  const { store, time, rec, talk, id } = scrim();
  time.now = 700; talk(); rec.cut();
  const session = rec.finish();
  store.saveReport(id, 1, { map: 'Ilios' }); writeFileSync(store.path(id, 'coach-1.ogg'), 'sound');
  session.state = 'ready'; store.save(session);
  store.cleanAudio(14);
  assert.ok(store.spoken(id, 1));
  store.cleanAudio(14, Date.now() + 15 * 864e5);
  assert.ok(!store.spoken(id, 1) && store.report(id, 1));
});

test('half-made and orphaned sound is swept up, but not while it is being made', () => {
  const { store, time, rec, talk, id } = scrim(), file = name => store.path(id, name), there = () => ['coach-1.ogg', 'coach-1.part.ogg', 'coach-2.ogg', 'coach-2.times.json'].filter(f => existsSync(file(f)));
  time.now = 700; talk(); rec.cut();
  store.saveReport(id, 1, { map: 'Ilios' });
  for (const name of ['coach-1.ogg', 'coach-1.part.ogg', 'coach-2.ogg', 'coach-2.times.json']) writeFileSync(file(name), 'sound');
  store.speaking.add(`${id}:1`);
  store.sweep(store.get(id));
  assert.deepEqual(there(), ['coach-1.ogg', 'coach-1.part.ogg']);
  store.speaking.clear();
  store.sweep(store.get(id));
  assert.deepEqual(there(), ['coach-1.ogg']);
  writeFileSync(file('coach-1.part.ogg'), 'sound');
  store.dropSpoken(id, 1);
  assert.deepEqual(there(), []);
  rec.finish();
});

test('the coach speaks by itself only when asked to, in time, and before the next map', () => {
  const session = { maps: [{ n: 1 }] }, ok = { on: true, pressed: 0, now: 60_000, session, n: 1 };
  assert.ok(maySpeak(ok));
  assert.ok(!maySpeak({ ...ok, on: false }));
  assert.ok(!maySpeak({ ...ok, now: 5 * 60_000 }));
  assert.ok(!maySpeak({ ...ok, session: { maps: [{ n: 1 }, { n: 2 }] } }));
  assert.ok(!maySpeak({ ...ok, newGame: true }));
  const logs = temp(), store = new Store(temp(), logs), before = Date.now() - 1000;
  assert.equal(store.newLog(before), false);
  writeFileSync(join(logs, 'Log.txt'), 'x');
  assert.deepEqual([store.newLog(before), store.newLog(Date.now() + 1000)], [true, false]);
  assert.equal(store.speaks('a'), false);
  store.setSpeaks('a', true);
  assert.deepEqual([store.speaks('a'), store.speaks('b')], [true, false]);
});

// A connection and a player that only remember what they were told.
function call() {
  const did = [], connection = Object.assign(new EventEmitter(), { state: { status: 'ready' }, joinConfig: { channelId: 'c', selfDeaf: false }, rejoin: c => did.push(c.selfMute ? 'mute' : 'unmute'), subscribe: () => { did.push('listen'); return { unsubscribe: () => did.push('unlisten') }; } });
  const players = [], player = () => { const p = Object.assign(new EventEmitter(), { play: what => did.push(`play ${what}`), stop: () => p.emit('idle') }); players.push(p); return p; };
  return { did, connection, players, speaker: new Speaker({ player, resource: p => p, breath: 1 }) };
}
const soon = () => new Promise(r => setTimeout(r, 10));

test('the bot unmutes to speak and is muted again whatever happens', async () => {
  const { did, connection, players, speaker } = call();
  const heard = speaker.play(connection, 'a.ogg');
  assert.ok(speaker.busy);
  await soon(); players[0].emit('idle');
  assert.equal(await heard, true);
  assert.deepEqual(did.splice(0), ['unmute', 'listen', 'play a.ogg', 'unlisten', 'mute']);
  const cut = speaker.play(connection, 'b.ogg');
  await soon(); await speaker.stop();
  assert.equal(await cut, false);
  assert.equal(did.splice(0).at(-1), 'mute');
  const early = speaker.play(connection, 'c.ogg');
  await speaker.stop();
  assert.equal(await early, false);
  assert.deepEqual(did.splice(0), ['unmute', 'mute']);
  const gone = speaker.play(connection, 'd.ogg');
  await soon(); connection.state.status = 'destroyed'; connection.emit('destroyed');
  assert.equal(await gone, false);
  assert.ok(!speaker.busy && did.at(-1) === 'unlisten');
});

test('two debriefs never play at once', async () => {
  const { did, connection, players, speaker } = call();
  const first = speaker.play(connection, 'a'), second = speaker.play(connection, 'b'), third = speaker.play(connection, 'c');
  await soon(); await soon(); players.at(-1).emit('idle');
  const ends = await Promise.all([first, second, third]);
  assert.equal(ends.filter(Boolean).length, 1);
  assert.equal(did.filter(x => x.startsWith('play')).length, 1);
});

test('the Discord debrief is short, safe and complete', () => {
  const { store, id, time, rec, talk } = scrim();
  time.now = 700; talk(); rec.cut(); store.saveMap(id, 1, written());
  const report = coachMap(store, store.get(id), 1), text = debriefText(report, { n: 1 });
  rec.finish();
  assert.match(text, /^\*\*Map 1\*\*\nI heard \d+ fights/);
  for (const part of ['Copy this', 'Fix this', 'Say this', 'Your jobs for the next map', '**rook**', '**Everyone**']) assert.ok(text.includes(part), part);
  assert.ok(text.length < 1200);
  const long = 'x'.repeat(500), players = Array.from({ length: 20 }, () => ({ who: long, job: { title: long, hits: 1, n: 3 }, finished: null }));
  assert.ok(debriefText({ ...report, map: long, players, best: { fight: 1, quote: { who: long, text: long } }, fix: { fight: 2, text: long, say: long, ask: long } }).length < 1200);
  const next = debriefText({ ...report, players: [{ who: 'rook', job: null, finished: { title: 'Say plan B', hits: 7, n: 10 } }] });
  assert.ok(next.includes('**rook** Say plan B, 7 of 10. Time for the next job') && !/done|habit|proven/i.test(next));
  const plain = s => s.replace(/[*@]/g, '\\$&');
  assert.ok(debriefText({ ...report, players: [{ who: '**@everyone**', job: { title: 'x', hits: 1, n: 2 } }] }, { plain }).includes('**\\*\\*\\@everyone\\*\\***'));
  assert.match(debriefText({ ...report, fix: { fight: 2, text: 'x', say: 'y', ask: 'Who should call it?' } }), /Say this: “y”\nTalk about it: Who should call it\?/);
  assert.match(debriefText({ ...report, fights: [] }), /could not hear any fights/);
});

test('the Live page keeps the maps that were written during the scrim', () => {
  const p = new Progress({ id: 'x', names: ['Bee', 'Ant'] });
  for (let i = 0; i < 3; i++) p.keep([{ who: 'Bee', start: 1, end: 3, text: 'Go.' }]); // Once for every map that is still to be written.
  p.apply({ type: 'voice', who: 'Bee', blocks: [[700, 710]], length: 900 }); p.apply({ type: 'line', who: 'Bee', start: 701, end: 702, text: 'Reset.' });
  assert.deepEqual([p.people[0].blocks, p.people[0].at, p.people[0].lines, p.lines.length], [[[1, 3], [700, 710]], 3, 2, 2]);
  p.apply({ type: 'restart' });
  assert.deepEqual([p.people[0].lines, p.lines.map(l => l.text)], [1, ['Go.']]);
  p.drop('Bee'); p.apply({ type: 'restart' });
  assert.deepEqual(p.lines, []);
});

test('the server hands out debriefs, and only those', async t => {
  const { store, id, time, rec, talk } = scrim();
  time.now = 700; talk(); rec.cut(); rec.finish();
  store.saveReport(id, 1, { map: 'Ilios' }); writeFileSync(store.path(id, 'coach-1.ogg'), 'sound');
  const server = await serve({ store, site: temp(), port: 0, homeNetwork: false });
  t.after(() => server.close());
  const ask = path => new Promise((done, fail) => request({ port: server.address().port, path, host: '127.0.0.1' }, res => { let body = ''; res.on('data', d => { body += d; }).on('end', () => done({ code: res.statusCode, type: res.headers['content-type'], body })); }).on('error', fail).end());
  const base = `/bot/${store.key}/${id}`, view = JSON.parse((await ask(base)).body);
  assert.deepEqual(view.coach, [{ n: 1, map: 'Ilios', json: `..${base}/coach/1.json`, audio: `..${base}/coach/1.ogg`, times: null }]);
  assert.equal((await ask(view.coach[0].audio.slice(2))).type, 'audio/ogg');
  assert.equal(JSON.parse((await ask(view.coach[0].json.slice(2))).body).map, 'Ilios');
  for (const name of ['2.json', '1.times.json', 'session.json', '..%2Fsession.json', '1.json%2F..%2Fsession.json', '1%0A.json', ''])
    assert.equal((await ask(`${base}/coach/${name}`)).code, 404, name);
});

test('the log is found from its place in the folder, with the time it was last written', () => {
  const folder = mkdtempSync(join(tmpdir(), 'voice-stat-')), logs = join(folder, 'logs');
  mkdirSync(logs);
  const store = new Store(folder, logs), session = store.create('Scrim', new Date(Date.now() - 700_000), 'g1');
  session.tracks = [...new Set(demoSegments().map(s => s.speaker))].map((name, i) => ({ file: `${i + 1}.ogg`, name, userId: String(i) }));
  session.maps = [{ n: 1, from: 0, to: null }];
  store.save(session);
  store.saveMap(session.id, 1, { speakers: session.tracks.map(t => ({ name: t.name, segments: demoSegments().filter(s => s.speaker === t.name) })) });
  writeFileSync(join(logs, 'Log.txt'), demoLog());
  assert.equal(coachMap(store, session, 1).source, 'log');
});
