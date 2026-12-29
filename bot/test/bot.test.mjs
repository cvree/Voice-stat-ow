import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { OggOpus, SILENCE, crc, samplesIn } from '../ogg.mjs';
import { Progress, keepPosted, recordingText, writingText } from '../progress.mjs';
import { Track } from '../recorder.mjs';
import { serve } from '../server.mjs';
import { Recording } from '../session.mjs';
import { Store } from '../store.mjs';
import { transcribe } from '../transcribe.mjs';

const temp = () => mkdtempSync(join(tmpdir(), 'voice-stat-'));
const speech = Buffer.from([0xf8, 1, 2, 3]); // 20 ms

function pages(path) {
  const file = readFileSync(path), out = [];
  for (let at = 0; at < file.length;) {
    assert.equal(file.toString('latin1', at, at + 4), 'OggS');
    const count = file[at + 26], body = file.subarray(at + 27, at + 27 + count).reduce((a, b) => a + b, 0), size = 27 + count + body;
    const page = Buffer.from(file.subarray(at, at + size)), sum = page.readUInt32LE(22);
    page.writeUInt32LE(0, 22);
    assert.equal(crc(page), sum);
    out.push({ flags: page[5], granule: Number(page.readBigUInt64LE(6)) });
    at += size;
  }
  return out;
}

test('packet lengths follow the Opus header', () => {
  assert.equal(samplesIn(SILENCE), 960);
  assert.equal(samplesIn(Buffer.from([0x78])), 960); // Hybrid, 20 ms
  assert.equal(samplesIn(Buffer.from([0x18])), 2880); // SILK, 60 ms
  assert.equal(samplesIn(Buffer.from([0xf9, 0])), 1920);
  assert.equal(samplesIn(Buffer.from([0xfb, 3])), 2880);
  assert.equal(samplesIn(Buffer.alloc(0)), 0);
});

test('Ogg pages are valid and end properly, also with long packets', () => {
  const path = join(temp(), 'a.ogg'), ogg = new OggOpus(path);
  for (const size of [1, 254, 255, 256, 1275]) for (let i = 0; i < 60; i++) ogg.write(Buffer.concat([Buffer.from([0xf8]), Buffer.alloc(size - 1)]));
  ogg.close(); ogg.close();
  const all = pages(path);
  assert.equal(all[0].flags, 2);
  assert.equal(all.at(-1).flags, 4);
  assert.equal(all.at(-1).granule, 300 * 960);
});

test('time in the file is time in the session', () => {
  let now = 0;
  const track = new Track(join(temp(), 'a.ogg'), () => now);
  const say = (from, seconds, jitter = 0) => { for (let i = 1; i <= seconds * 50; i++) { now = from + i * .02 + (i % 7) * jitter; track.push(speech); } };
  say(5, 1);
  assert.ok(Math.abs(track.ogg.samples / 48000 - 6) < .03);
  say(3600, 2, .01);
  assert.ok(Math.abs(track.ogg.samples / 48000 - 3602) < .1);
  assert.equal(track.packets, 150);
  track.close();
});

test('frames that arrive still encrypted are dropped and counted', () => {
  const track = new Track(join(temp(), 'a.ogg'), () => 1);
  track.push(Buffer.from([0xf8, 9, 9, 0xfa, 0xfa]));
  assert.deepEqual([track.packets, track.lost, track.ogg.samples], [0, 1, 0]);
  track.close();
});

class Receiver {
  streams = new Map();
  subscribe(id) { const s = new EventEmitter(); s.destroy = () => { this.streams.delete(id); s.emit('close'); }; this.streams.set(id, s); return s; }
  speak(id) { this.streams.get(id)?.emit('data', speech); }
}
function recording() {
  const store = new Store(temp()), receiver = new Receiver();
  return { store, receiver, rec: new Recording({ store, channel: 'Scrim', receiver, manual: 0 }) };
}

test('nobody is recorded before they agree, and saying no deletes the file', () => {
  const { store, receiver, rec } = recording();
  receiver.speak('1');
  assert.equal(receiver.streams.size, 0);
  rec.agree('1', 'Bee'); rec.agree('2', 'Bee'); rec.agree('2', 'Bee');
  assert.deepEqual(rec.names(), ['Bee', 'Bee 2']);
  receiver.speak('1'); receiver.speak('2');
  rec.decline('1');
  assert.ok(!receiver.streams.has('1'));
  assert.ok(!existsSync(store.path(rec.session.id, '1.ogg')));
  rec.agree('1', 'Bee'); receiver.speak('1');
  const session = rec.finish();
  assert.deepEqual(session.tracks.map(t => [t.userId, t.file, t.packets]), [['2', '2.ogg', 1], ['1', '3.ogg', 1]]);
  assert.equal(receiver.streams.size, 0);
  assert.equal(store.get(session.id).state, 'recorded');
});

test('a dropped stream is picked up again', async () => {
  const { receiver, rec } = recording();
  rec.agree('1', 'Bee');
  const first = receiver.streams.get('1');
  first.emit('error', new Error('decrypt')); first.destroy();
  await new Promise(r => setTimeout(r, 350));
  receiver.speak('1');
  assert.equal(rec.finish().tracks[0].packets, 1);
});

test('forget removes one voice and its lines everywhere, and nothing else', () => {
  const { store, receiver, rec } = recording();
  rec.agree('1', 'Bee'); rec.agree('2', 'Ant'); receiver.speak('1'); receiver.speak('2');
  const { id } = rec.finish();
  store.saveTranscript(id, { speakers: [{ name: 'Bee', segments: [] }, { name: 'Ant', segments: [] }] });
  store.setName('1', 'Bee');
  assert.deepEqual(store.forget('1').map(s => s.id), [id]);
  assert.deepEqual(store.transcript(id).speakers.map(s => s.name), ['Ant']);
  assert.ok(!existsSync(store.path(id, '1.ogg')) && existsSync(store.path(id, '2.ogg')));
  assert.deepEqual(store.names(), {});
});

test('old voice is deleted, the transcript stays', () => {
  const { store, receiver, rec } = recording();
  rec.agree('1', 'Bee'); receiver.speak('1');
  const session = rec.finish();
  store.saveTranscript(session.id, { speakers: [] }); session.state = 'ready'; store.save(session);
  store.cleanAudio(14);
  assert.ok(existsSync(store.path(session.id, '1.ogg')));
  store.cleanAudio(14, Date.now() + 15 * 864e5);
  assert.ok(!existsSync(store.path(session.id, '1.ogg')) && store.transcript(session.id));
});

const ask = (port, path, headers = {}) => new Promise((done, fail) => request({ port, path, headers, host: '127.0.0.1' }, res => {
  const parts = []; res.on('data', d => parts.push(d)).on('end', () => done({ code: res.statusCode, headers: res.headers, body: Buffer.concat(parts) }));
}).on('error', fail).end());

test('the server gives a scrim only to someone with the key', async t => {
  const site = temp(), logs = temp(), folder = temp();
  mkdirSync(join(site, 'room')); writeFileSync(join(site, 'room', 'index.html'), 'room');
  writeFileSync(join(folder, 'secret.txt'), 'secret');
  const store = new Store(folder, logs), receiver = new Receiver();
  const rec = new Recording({ store, channel: 'Scrim', receiver, manual: 0 });
  rec.agree('1', 'Bee'); receiver.speak('1');
  writeFileSync(join(logs, 'Log-new.txt'), 'new'); writeFileSync(join(logs, 'Log-old.txt'), 'old');
  utimesSync(join(logs, 'Log-old.txt'), 1000, 1000);
  const session = rec.finish();
  store.saveTranscript(session.id, { speakers: [] }); session.state = 'ready'; store.save(session);
  const server = await serve({ store, site, port: 0, homeNetwork: false });
  t.after(() => server.close());
  const { port, address } = server.address(), base = `/bot/${store.key}/${session.id}`;
  assert.equal(address, '127.0.0.1');
  assert.equal((await ask(port, '/room/')).body.toString(), 'room');
  const view = JSON.parse((await ask(port, `/bot/${store.key}/latest`)).body);
  assert.deepEqual(view.files.map(f => f.name), ['Log-new.txt', 'comms.json']);
  assert.deepEqual(view.audio.map(a => a.name), ['Bee']);
  for (const f of [...view.files, ...view.audio]) assert.equal((await ask(port, f.url.slice(2))).code, 200);
  const part = await ask(port, `${base}/voice/1.ogg`, { Range: 'bytes=0-3' });
  assert.deepEqual([part.code, part.body.toString()], [206, 'OggS']);
  for (const path of ['/bot/wrong/latest', `${base}/voice/session.json`, `${base}/voice/..%2Fsession.json`, `${base}/log/Log-old.txt`, `/bot/${store.key}/..`, '/..%2Fkey.txt', '/%2e%2e/secret.txt', `/${encodeURIComponent(join(folder, 'secret.txt'))}`, '/%'])
    assert.equal((await ask(port, path)).code, 404, path);
  assert.equal((await ask(port, base, { Host: 'evil.example' })).code, 403);
});

const step = (progress, ...events) => events.forEach(e => progress.apply(e));
const started = (now = Date.now) => {
  const p = new Progress({ id: '20260101-000000', names: ['Bee', 'Ant'], now });
  step(p, { type: 'voice', who: 'Bee', blocks: [[0, 10], [20, 30]], length: 60 }, { type: 'voice', who: 'Ant', blocks: [], length: 60 }, { type: 'turn', who: 'Bee' });
  return p;
};

test('progress follows the transcriber and the time left comes from its real speed', () => {
  let now = 0;
  const p = started(() => now);
  assert.equal(p.stage, 'writing');
  assert.equal(p.left(), null);
  now = 30_000;
  step(p, { type: 'line', who: 'Bee', start: 1, end: 2, text: 'Go now.' }, { type: 'read', who: 'Bee', at: 10, percent: 50 });
  assert.equal(p.left(), 30);
  assert.match(writingText(p), /50%\*\*, under a minute left[\s\S]*Bee  ▰▰▰▰▰▱▱▱▱▱ 1 line\n/);
  assert.ok(!writingText(p).includes('Go now'));
  assert.ok(writingText(p, { lines: true }).includes('Go now'));
  step(p, { type: 'restart' });
  assert.deepEqual([p.lines.length, p.percent, p.left()], [0, 0, null]);
  p.ready(1);
  assert.equal(p.state().percent, 100);
});

test('someone who takes their voice back disappears from the live view and stays gone', () => {
  const p = started(), sent = [];
  p.watch((type, data) => sent.push([type, data]));
  step(p, { type: 'line', who: 'Bee', start: 1, end: 2, text: 'Go now.' });
  p.drop('Bee');
  step(p, { type: 'line', who: 'Bee', start: 3, end: 4, text: 'More.' }, { type: 'turn', who: 'Bee' }, { type: 'read', who: 'Bee', at: 10, percent: 50 });
  assert.deepEqual([p.people.map(x => x.name), p.lines, p.turn, p.percent], [['Ant'], [], null, 50]);
  assert.deepEqual(sent.findLast(([type]) => type === 'all')[1].lines, []);
  assert.ok(!JSON.stringify(p.all()).includes('Bee'));
});

test('while recording, everyone can see whose voice arrives', () => {
  let now = 0;
  const heard = new Track(join(temp(), 'a.ogg'), () => now), silent = new Track(join(temp(), 'b.ogg'), () => now), broken = new Track(join(temp(), 'c.ogg'), () => now);
  for (const from of [5, 5.3, 9]) for (let i = 1; i <= 10; i++) { now = from + i * .02; heard.push(speech); }
  for (let i = 0; i < 60; i++) broken.push(Buffer.from([0xf8, 9, 9, 0xfa, 0xfa]));
  assert.equal(heard.voice.length, 2);
  const p = new Progress({ id: '20260101-000000', stage: 'recording' });
  p.hear([{ name: 'Bee', track: heard }, { name: 'Ant', track: silent }, { name: 'Cat', track: broken }], now);
  assert.deepEqual(p.people.map(x => x.talking), [true, false, false]);
  assert.match(recordingText(p), /Bee  talked 0:00\nAnt  nothing heard yet\nCat  sound is breaking up/);
  p.stop(['Bee']);
  assert.deepEqual([p.stage, p.people.map(x => x.name)], ['waiting', ['Bee']]);
  clearTimeout(p.timer); for (const t of [heard, silent, broken]) t.close();
});

test('the Discord message is edited only when it changes, and once more at the end', async () => {
  const p = started(), edits = [];
  const done = keepPosted(p, async text => edits.push(text), () => writingText(p), 20);
  for (let i = 0; i < 5; i++) step(p, { type: 'line', who: 'Bee', start: i, end: i + 1, text: 'Go.' });
  await new Promise(r => setTimeout(r, 60));
  assert.equal(edits.length, 1);
  p.ready(0);
  await done();
  assert.equal(edits.length, 2);
  assert.match(edits[1], /Transcript written\.\*\* 5 lines/);
});

test('the transcriber reports steps, and other output still reaches the window', async () => {
  const folder = temp(), events = [], said = [];
  mkdirSync(join(folder, 'tools'));
  writeFileSync(join(folder, 'tools', 'transcribe.py'), 'import sys, time\nw = sys.stdout\nw.write(\'{"type":"tu\'); w.flush(); time.sleep(.05)\nw.write(\'rn","who":"Zo\\u00eb"}\\nplain words\\n{"type":"note","text":"Wrote it"}\\n\')\n');
  await transcribe({ python: process.platform === 'win32' ? 'python' : 'python3', root: folder, folder, model: 'x', words: '', report: e => events.push(e), log: t => said.push(t) });
  assert.deepEqual(events, [{ type: 'turn', who: 'Zoë' }]);
  assert.deepEqual(said, ['plain words', 'Wrote it']);
});

test('the Live page gets everything so far, then every line as it is written', async t => {
  const store = new Store(temp()), receiver = new Receiver();
  const rec = new Recording({ store, channel: 'Scrim', receiver, manual: 0 });
  rec.agree('1', 'Bee'); receiver.speak('1');
  const session = rec.finish(), live = new Map();
  const server = await serve({ store, site: temp(), port: 0, homeNetwork: false, live });
  t.after(() => { server.closeAllConnections(); server.close(); });
  const { port } = server.address(), path = `/bot/${store.key}/${session.id}/live`;
  assert.equal((await ask(port, path)).code, 404); // Neither finished nor being worked on.
  const p = started(); live.set(session.id, p);
  assert.equal((await ask(port, path.replace(store.key, 'wrong'))).code, 404);
  let text = '';
  const wait = async re => { for (let i = 0; i < 100 && !re.test(text); i++) await new Promise(r => setTimeout(r, 10)); assert.match(text, re); };
  const req = request({ port, path, host: '127.0.0.1' }, res => res.setEncoding('utf8').on('data', d => { text += d; }).on('error', () => {})); req.on('error', () => {}).end();
  await wait(/event: all\ndata: \{.*"stage":"writing"/);
  step(p, { type: 'line', who: 'Bee', start: 1, end: 2, text: 'Go now.' });
  await wait(/event: line\ndata: \{"who":"Bee","start":1,"end":2,"text":"Go now\."\}\n\n/);
  assert.equal(p.watchers.size, 1);
  req.destroy();
  for (let i = 0; i < 100 && p.watchers.size; i++) await new Promise(r => setTimeout(r, 10));
  assert.equal(p.watchers.size, 0);
  live.clear(); store.saveTranscript(session.id, { speakers: [{ name: 'Bee', segments: [{ start: 1, end: 2, text: 'Go now.' }] }] }); session.state = 'ready'; store.save(session);
  text = '';
  request({ port, path, host: '127.0.0.1' }, res => res.setEncoding('utf8').on('data', d => { text += d; }).on('error', () => {})).on('error', () => {}).end();
  await wait(/"stage":"ready".*"text":"Go now\."/);
});
