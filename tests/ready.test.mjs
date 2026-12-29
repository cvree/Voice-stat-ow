import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { appleTime, collector, readApple, recordScanner } from '../site/ready/apple.js';
import { readCsv, rows, TEMPLATE } from '../site/ready/csv.js';
import { demo } from '../site/ready/demo.js';
import { pages, readFitbit, revoke, SCOPES, shape, signedIn, signIn } from '../site/ready/fitbit.js';
import { addDays, beatsByDay, beatsWithout, civil, mergeBeats, mergeReady, nights, offsetIn, record, withoutSource } from '../site/ready/nights.js';
import { keeper } from '../site/ready/keep.js';
import { readFile, writeFile } from '../site/player/data.js';
import { connectStrap, parseBeat } from '../site/ready/strap.js';
import { habitNights, mapTimes, middleTime, range, sleepComms, summary } from '../site/ready/summary.js';

// Every person, watch, night and heartbeat in this file is made up.
const today = '2026-12-10';
const rec = (type, from, to, value, { source = 'Watch', inside = '' } = {}) => `<Record type="HK${type}" sourceName="${source}" device="&lt;&lt;HKDevice: 0x1>, name:Watch>" startDate="${from}" endDate="${to}" value="${value}"${inside ? `>${inside}</Record>` : '/>'}\n`;
const asleep = (from, to, stage = 'AsleepCore', o) => rec('CategoryTypeIdentifierSleepAnalysis', from, to, `HKCategoryValueSleepAnalysis${stage}`, o);
const xml = body => `<?xml version="1.0"?>\n<!DOCTYPE HealthData [\n<!ELEMENT Record (MetadataEntry*)>\n<!ATTLIST Record type CDATA #REQUIRED>]>\n<HealthData locale="en_GB">\n<ExportDate value="x"/>\n${body}</HealthData>`;
const apple = (body, o = {}) => readApple(new Blob([xml(body)]), { today, ...o });

function zip(files, { big = false } = {}) {
  const parts = [], list = []; let at = 0;
  for (const [name, text] of files) {
    const n = Buffer.from(name), data = deflateRawSync(text), full = Buffer.byteLength(text), head = Buffer.alloc(30), row = Buffer.alloc(46);
    // Like the phone does it: sizes are missing in front of the file and come after it.
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(8, 6); head.writeUInt16LE(8, 8); head.writeUInt16LE(n.length, 26); head.writeUInt16LE(4, 28);
    const extra = big ? Buffer.alloc(28) : Buffer.alloc(0);
    if (big) { extra.writeUInt16LE(1, 0); extra.writeUInt16LE(24, 2); extra.writeBigUInt64LE(BigInt(full), 4); extra.writeBigUInt64LE(BigInt(data.length), 12); extra.writeBigUInt64LE(BigInt(at), 20); }
    row.writeUInt32LE(0x02014b50, 0); row.writeUInt16LE(8, 10); row.writeUInt32LE(big ? 0xffffffff : data.length, 20); row.writeUInt32LE(big ? 0xffffffff : full, 24); row.writeUInt16LE(n.length, 28); row.writeUInt16LE(extra.length, 30); row.writeUInt32LE(big ? 0xffffffff : at, 42);
    const all = Buffer.concat([head, n, Buffer.alloc(4), data, Buffer.alloc(16)]); parts.push(all); at += all.length; list.push(row, n, extra);
  }
  const central = Buffer.concat(list), end = Buffer.alloc(22), tail = [];
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt32LE(big ? 0xffffffff : central.length, 12); end.writeUInt32LE(big ? 0xffffffff : at, 16);
  if (big) { const z = Buffer.alloc(56), l = Buffer.alloc(20); z.writeUInt32LE(0x06064b50, 0); z.writeBigUInt64LE(BigInt(central.length), 40); z.writeBigUInt64LE(BigInt(at), 48); l.writeUInt32LE(0x07064b50, 0); l.writeBigUInt64LE(BigInt(at + central.length), 8); tail.push(z, l); }
  return new Blob([...parts, central, ...tail, end]);
}

test('Apple: stages across midnight become one night on the day of waking up', async () => {
  const r = await apple(asleep('2026-12-08 23:40:00 +0100', '2026-12-09 01:00:00 +0100') + asleep('2026-12-09 01:00:00 +0100', '2026-12-09 02:00:00 +0100', 'AsleepDeep')
    + asleep('2026-12-09 02:00:00 +0100', '2026-12-09 02:30:00 +0100', 'Awake') + asleep('2026-12-09 02:30:00 +0100', '2026-12-09 07:00:00 +0100', 'AsleepREM') + asleep('2026-12-08 22:50:00 +0100', '2026-12-09 07:20:00 +0100', 'InBed', { source: 'Phone' }));
  assert.deepEqual(r.ready.map(x => [x.id, x.sleep]), [['2026-12-09', { start: '2026-12-08T23:40:00+01:00', end: '2026-12-09T07:00:00+01:00', minutes: 410 }]]);
  assert.ok(!JSON.stringify(r).match(/Deep|REM|staged/), 'sleep stages are never kept');
});

test('Apple: two sources for one night are not added up, and the one with detail wins', async () => {
  const watch = asleep('2026-12-08 23:30:00 +0000', '2026-12-09 06:30:00 +0000'), app = asleep('2026-12-08 22:30:00 +0000', '2026-12-09 07:30:00 +0000', 'AsleepUnspecified', { source: 'Some app' });
  for (const body of [watch + app, app + watch, watch + watch + app]) assert.equal((await apple(body)).ready[0].sleep.minutes, 420);
  // The same sleep, but the app says it ended just before midnight. It still counts once.
  const early = asleep('2026-12-08 18:00:00 +0000', '2026-12-09 00:05:00 +0000'), other = asleep('2026-12-08 18:00:00 +0000', '2026-12-08 23:55:00 +0000', 'AsleepUnspecified', { source: 'Some app' });
  assert.equal((await apple(early + other)).ready.length, 1);
});

test('Apple: naps do not replace nights, and a watch on the charger is not a short night', async () => {
  const r = await apple(asleep('2026-12-08 23:30:00 +0000', '2026-12-09 06:30:00 +0000') + asleep('2026-12-09 14:00:00 +0000', '2026-12-09 16:30:00 +0000') + asleep('2026-12-10 05:00:00 +0000', '2026-12-10 05:40:00 +0000'));
  assert.deepEqual(r.ready.map(x => [x.id, x.sleep.minutes]), [['2026-12-09', 420]]);
});

test('Apple: the zone slept in counts, not the one the phone is in today', async () => {
  const seoul = inside => asleep('2026-12-08 15:30:00 +0000', '2026-12-08 22:30:00 +0000', 'AsleepCore', { inside });
  const r = await apple(seoul('<MetadataEntry key="HKTimeZone" value="Asia/Seoul"/>'));
  assert.deepEqual(r.ready[0].sleep, { start: '2026-12-09T00:30:00+09:00', end: '2026-12-09T07:30:00+09:00', minutes: 420 });
  assert.equal(r.ready[0].id, '2026-12-09');
  assert.equal((await apple(seoul('<MetadataEntry key="HKTimeZone" value="Not/AZone"/>'))).ready[0].id, '2026-12-08');
  // The night the clocks go back is an hour longer than it looks.
  const back = await readApple(new Blob([xml(asleep('2026-10-24 23:00:00 +0200', '2026-10-25 07:00:00 +0100'))]), { today: '2026-11-01' });
  assert.equal(back.ready[0].sleep.minutes, 540);
  assert.equal(offsetIn('Asia/Kolkata', 0), 330); assert.equal(offsetIn('America/New_York', Date.parse('2026-07-01')), -240); assert.equal(offsetIn('UTC', 0), 0);
  assert.deepEqual(appleTime('2026-12-08 23:40:00 -0330'), { ms: Date.parse('2026-12-09T03:10:00Z'), offset: -210 }); assert.equal(appleTime('yesterday'), null);
});

test('Apple: HRV counts at night only, needs two readings, and the newest resting number of a day stands', async () => {
  const hrv = (t, v) => rec('QuantityTypeIdentifierHeartRateVariabilitySDNN', t, t, v, { inside: '<HeartRateVariabilityMetadataList><InstantaneousBeatsPerMinute bpm="60" time="1"/></HeartRateVariabilityMetadataList>' });
  const rest = (t, v) => rec('QuantityTypeIdentifierRestingHeartRate', '2026-12-09 00:00:00 +0000', t, v);
  const night = asleep('2026-12-08 23:30:00 +0000', '2026-12-09 06:30:00 +0000');
  const r = await apple(night + hrv('2026-12-09 01:00:00 +0000', 40) + hrv('2026-12-09 04:00:00 +0000', 90) + hrv('2026-12-09 15:00:00 +0000', 200) + rest('2026-12-09 20:00:00 +0000', 58) + rest('2026-12-09 09:00:00 +0000', 70));
  assert.equal(r.ready[0].hrv, 60); assert.equal(r.ready[0].resting, 58);
  assert.equal((await apple(night + hrv('2026-12-09 01:00:00 +0000', 40))).ready[0].hrv, null);
});

test('Apple: any cut of the stream gives the same records', async () => {
  const text = xml(asleep('2026-12-08 23:30:00 +0000', '2026-12-09 06:30:00 +0000', 'AsleepCore', { source: 'Zoë’s > watch', inside: '<MetadataEntry key="a" value="b > c"/>' }) + rec('QuantityTypeIdentifierHeartRate', '2026-12-09 12:00:00 +0000', '2026-12-09 12:00:00 +0000', 71) + rec('QuantityTypeIdentifierStepCount', '2026-12-09 12:00:00 +0000', '2026-12-09 12:00:00 +0000', 71));
  const run = size => { const got = [], s = recordScanner('2026-01-01', (...a) => got.push(a)); for (let i = 0; i < text.length; i += size) s.push(text.slice(i, i + size)); assert.equal(s.end(), 3); return got; };
  const whole = run(1e9); assert.equal(whole.length, 2);
  for (let size = 1; size < 90; size++) assert.deepEqual(run(size), whole);
});

test('Apple: the zip is read in place, with or without 64-bit sizes', async () => {
  const body = xml(asleep('2026-12-08 23:30:00 +0000', '2026-12-09 06:30:00 +0000')), files = [['apple_health_export/export_cda.xml', `<x>${'z'.repeat(9e3)}</x>`], ['apple_health_export/export.xml', body]];
  for (const big of [false, true]) assert.equal((await readApple(zip(files, { big }), { today })).ready[0].sleep.minutes, 420);
  // A phone in another language names the file differently.
  assert.equal((await readApple(zip([files[0], ['apple_health_export/Exportación.xml', body]]), { today })).ready.length, 1);
  await assert.rejects(readApple(zip([['photo.jpg', 'x']]), { today }), { plain: true });
  const whole = zip(files), cut = whole.slice(0, whole.size - 60); await assert.rejects(readApple(cut, { today }), { plain: true });
  await assert.rejects(readApple(new Blob(['hello']), { today }), { plain: true }); await assert.rejects(readApple(new Blob(['<html></html>']), { today }), { plain: true }); await assert.rejects(readApple(new Blob([]), { today }), { plain: true });
});

test('Apple: a big file goes through without being held, old data is skipped, and it can be stopped', async () => {
  const old = rec('QuantityTypeIdentifierHeartRate', '2024-01-01 12:00:00 +0000', '2024-01-01 12:00:00 +0000', 71), chunk = new TextEncoder().encode(old.repeat(4000)); let made = 0;
  const N = 150, size = chunk.length * N, head = new TextEncoder().encode('<HealthData>'), night = new TextEncoder().encode(asleep('2026-12-08 23:30:00 +0000', '2026-12-09 06:30:00 +0000'));
  const file = () => ({ size, slice: () => new Blob([head]), stream: () => new ReadableStream({ start(c) { made = 0; c.enqueue(head); }, pull(c) { if (made++ < N) c.enqueue(chunk); else { c.enqueue(night); c.close(); } } }, { highWaterMark: 1 }) });
  assert.ok(size > 1e8);
  globalThis.gc?.(); const before = process.memoryUsage().arrayBuffers, seen = []; let peak = 0;
  const r = await readApple(file(), { today, onProgress: p => { seen.push(p); peak = Math.max(peak, process.memoryUsage().arrayBuffers - before); } });
  assert.equal(r.ready.length, 1); assert.equal(r.beats.size, 0); assert.ok(seen.length > 5 && seen.at(-1) === 1); assert.ok(peak < size / 2, `held ${peak} of ${size}`);
  const stop = new AbortController();
  await assert.rejects(readApple(file(), { today, signal: stop.signal, onProgress: () => stop.abort(new Error('stopped')) }), /stopped/); assert.ok(made < N);
});

test('CSV: quotes, semicolons, bad lines and nights across midnight', () => {
  const utc = () => 0, r = readCsv('\uFEFFDate;Asleep;Awake;Resting HR;HRV\r\n2026-12-09;23:30;7:15;58,4;"52,5"\r\n2026-12-10;01:10;08:00;;\r\n12/11/2026;23:00;07:00;50;50\r\n2026-02-30;23:00;07:00;50;50\r\n2026-12-07;;;900;\r\n\r\n', utc);
  assert.deepEqual(r.ready.map(x => [x.id, x.sleep?.start, x.sleep?.minutes, x.resting, x.hrv]), [['2026-12-09', '2026-12-08T23:30:00+00:00', 465, 58.4, 52.5], ['2026-12-10', '2026-12-10T01:10:00+00:00', 410, null, null]]);
  assert.equal(r.skipped, 3);
  assert.equal(readCsv(TEMPLATE, utc).ready[0].sleep.minutes, 440);
  assert.deepEqual(rows('a,"b ""c"", d"\n1,2'), [['a', 'b "c", d'], ['1', '2']]);
  assert.throws(() => readCsv('hello'), { plain: true });
  assert.deepEqual(readCsv('date,minutes\n2026-12-09,400').ready[0].sleep, { start: null, end: null, minutes: 400 });
});

const iv = (a, b, off = '3600s') => ({ interval: { startTime: a, endTime: b, startUtcOffset: off, endUtcOffset: off } });
const google = {
  sleep: [{ sleep: { ...iv('2026-12-08T22:40:00Z', '2026-12-09T06:00:00Z'), type: 'STAGES', metadata: { mainSleep: true }, summary: { minutesAsleep: '401' } } }, { sleep: { ...iv('2026-12-09T13:00:00Z', '2026-12-09T15:30:00Z'), type: 'CLASSIC', metadata: { nap: true }, summary: { minutesAsleep: '140' } } },
    { sleep: { ...iv('2026-12-09T23:00:00Z', '2026-12-10T05:00:00Z'), stages: [{ type: 'LIGHT', startTime: '2026-12-09T23:00:00Z', endTime: '2026-12-10T04:00:00Z' }, { type: 'AWAKE', startTime: '2026-12-10T04:00:00Z', endTime: '2026-12-10T05:00:00Z' }] } }],
  resting: [{ dailyRestingHeartRate: { date: { year: 2026, month: 12, day: 9 }, beatsPerMinute: '57' } }],
  hrv: [{ dailyHeartRateVariability: { date: { year: 2026, month: 12, day: 9 }, averageHeartRateVariabilityMilliseconds: 48.26 } }, { dailyHeartRateVariability: { date: { year: 2026, month: 12, day: 8 } } }],
  beats: [{ heartRate: { sampleTime: { physicalTime: '2026-12-08T23:30:00Z', utcOffset: '3600s' }, beatsPerMinute: '91' } }]
};
test('Fitbit: answers shaped like the Google Health API become days', () => {
  const r = shape(google);
  assert.deepEqual(r.ready.map(x => [x.id, x.sleep?.minutes, x.resting, x.hrv]), [['2026-12-09', 401, 57, 48.3], ['2026-12-10', 300, null, null]]);
  assert.equal(r.ready[0].sleep.start, '2026-12-08T23:40:00+01:00');
  assert.deepEqual([...r.beats], [['2026-12-09', [[Date.parse('2026-12-08T23:30:00Z') / 1000, 91]]]]);
  assert.deepEqual(shape({}).ready, []);
});

test('Fitbit: pages, filters, header, retries and plain errors', async () => {
  const asked = [], reply = (status, body = {}) => ({ status, ok: status < 300, headers: new Headers(), json: async () => body });
  const get = async (href, o) => { const u = new URL(href); asked.push(u); assert.equal(o.headers.Authorization, 'Bearer T'); assert.ok(!href.includes('Bearer')); const t = u.pathname.split('/')[5];
    if (t === 'sleep') return u.searchParams.get('pageToken') ? reply(200, { dataPoints: google.sleep.slice(1) }) : reply(200, { dataPoints: google.sleep.slice(0, 1), nextPageToken: 'n' });
    return reply(200, { dataPoints: { 'daily-resting-heart-rate': google.resting, 'daily-heart-rate-variability': google.hrv, 'heart-rate': google.beats }[t] }); };
  const map = { from: Date.parse('2026-12-08T23:00:00Z'), to: Date.parse('2026-12-08T23:40:00Z') };
  const r = await readFitbit({ token: 'T', scope: Object.values(SCOPES).join(' '), since: '2026-08-12', maps: [map], get });
  assert.equal(r.ready.length, 2); assert.deepEqual(r.missing, []); assert.equal(asked.length, 5);
  assert.ok(asked.every(u => u.origin === 'https://health.googleapis.com' && u.pathname.endsWith('/dataPoints:reconcile')));
  assert.deepEqual([asked[0], asked[4]].map(u => u.searchParams.get('filter')), ['sleep.interval.civil_end_time >= "2026-08-12"', 'heart_rate.sample_time.physical_time >= "2026-12-08T23:00:00.000Z" AND heart_rate.sample_time.physical_time < "2026-12-08T23:40:00.000Z"']);
  const only = await readFitbit({ token: 'T', scope: SCOPES.sleep, since: '2026-08-12', maps: [map], get }); assert.deepEqual(only.missing, ['heart rate']); assert.equal(only.beats.size, 0);
  await assert.rejects(readFitbit({ token: 'T', scope: 'openid', since: today, get }), { plain: true });
  let n = 0; const waits = [], o = { token: 'T', size: 1, wait: async ms => waits.push(ms) };
  assert.deepEqual(await pages('sleep', 'f', { ...o, get: async () => ++n < 3 ? reply(429) : reply(200) }), []); assert.deepEqual(waits, [1000, 2000]);
  await assert.rejects(pages('sleep', 'f', { ...o, get: async () => reply(401) }), { signIn: true }); await assert.rejects(pages('sleep', 'f', { ...o, get: async () => reply(403) }), { denied: true });
  await assert.rejects(pages('sleep', 'f', { ...o, get: async () => { throw new TypeError('x'); } }), { plain: true });
  await assert.rejects(pages('sleep', 'f', { ...o, get: async () => reply(200, { nextPageToken: 'same' }) }), { plain: true });
});

test('Fitbit: asks for two read scopes, keeps the token in memory, gives it back once', async () => {
  let asked; const oauth = { initTokenClient: c => ({ requestAccessToken() { asked = c; c.callback({ access_token: 'T', scope: c.scope, expires_in: 3599 }); } }), revoke: (t, done) => done({ successful: t === 'T' }) };
  globalThis.window = { google: { accounts: { oauth2: oauth } } };
  globalThis.document = { createElement: () => ({}), head: { append: s => queueMicrotask(s.onload) } };
  await signIn(oauth, 'id'); assert.equal(asked.scope.split(' ').length, 2); assert.ok(asked.scope.split(' ').every(s => s.endsWith('.readonly'))); assert.ok(!('client_secret' in asked));
  assert.equal(signedIn().token, 'T'); assert.equal(await revoke(), true); assert.equal(signedIn(), null); assert.equal(await revoke(), false);
  await assert.rejects(signIn({ initTokenClient: c => ({ requestAccessToken() { c.error_callback({ type: 'popup_closed' }); } }) }, 'id'), { plain: true });
  delete globalThis.window; delete globalThis.document;
});

test('merging: newest import wins number by number, and one source can be taken out', () => {
  const a = record(today, 'Apple Health', { sleep: { minutes: 400 }, hrv: 40 }), f = record(today, 'Fitbit', { sleep: { minutes: 420 }, resting: 55 }), m = mergeReady(a, f);
  assert.deepEqual([m.sleep.minutes, m.resting, m.hrv, m.from], [420, 55, 40, { sleep: 'Fitbit', resting: 'Fitbit', hrv: 'Apple Health' }]);
  const left = withoutSource(m, 'Fitbit'); assert.deepEqual([left.sleep, left.resting, left.hrv, left.source], [null, null, 40, 'Apple Health']); assert.equal(withoutSource(f, 'Fitbit'), null);
  assert.equal(withoutSource({ id: today, sleep: { minutes: 1 }, resting: null, hrv: null, source: 'Fitbit' }, 'Fitbit'), null, 'a record with no from still works');
  const one = mergeBeats(undefined, today, 'Fitbit', [[60, 90], [125, 91]]), two = mergeBeats(one, today, 'Heart rate strap', [[61, 100], [62, 101]]);
  assert.deepEqual(two.points, [[61, 100], [62, 101], [125, 91]]); assert.deepEqual(beatsWithout(two, 'Heart rate strap').points, one.points); assert.equal(beatsWithout(one, 'Fitbit'), null);
  assert.deepEqual(mergeBeats(one, today, 'Fitbit', [[60, 90]]).points, one.points);
  assert.deepEqual([...beatsByDay([[86395, 80], [86400, 81], [86401, 82], [86410, 0]], () => 0)], [['1970-01-01', [[86395, 80]]], ['1970-01-02', [[86400, 81]]]]);
  assert.equal(civil(0, -210), '1969-12-31T20:30:00-03:30'); assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(nights([]).size, 0);
});

const bytes = (...b) => new DataView(Uint8Array.from(b).buffer);
test('strap: 8 and 16 bit values, contact, energy and beat gaps', () => {
  assert.deepEqual(parseBeat(bytes(0, 72)), { bpm: 72, contact: null, rr: [] });
  assert.deepEqual(parseBeat(bytes(0b00110, 72)), { bpm: 72, contact: true, rr: [] }); assert.equal(parseBeat(bytes(0b00100, 72)).contact, false); assert.equal(parseBeat(bytes(0b00010, 72)).contact, null);
  assert.deepEqual(parseBeat(bytes(0b11001, 0x2c, 1, 9, 9, 0, 4, 0, 2)), { bpm: 300, contact: null, rr: [1000, 500] });
  assert.deepEqual(parseBeat(bytes(0b10000, 60, 0, 4, 7)).rr, [1000]); assert.equal(parseBeat(bytes(1, 72)), null); assert.equal(parseBeat(bytes()), null);
});
test('strap: saves without a timer, skips bad contact, comes back after a drop, saves the rest at the end', async () => {
  let t = 1e12, fails = 1; const saved = [], states = [], line = new EventTarget(), device = new EventTarget();
  line.startNotifications = async () => {}; device.name = 'Made-up strap';
  device.gatt = { connected: true, connect: async () => { if (states.includes('lost') && fails-- > 0) throw new Error('out of range'); return { getPrimaryService: async () => ({ getCharacteristic: async () => line }) }; }, disconnect() { this.connected = false; } };
  const beat = (...b) => { line.value = bytes(...b); line.dispatchEvent(new Event('characteristicvaluechanged')); t += 1000; }, tick = () => new Promise(r => setTimeout(r, 5));
  const s = await connectStrap({ bluetooth: { requestDevice: async o => { assert.deepEqual(o, { filters: [{ services: ['heart_rate'] }] }); return device; } }, onBeat() {}, onState: x => states.push(x), save: async p => saved.push(...p), now: () => t, wait: async () => {} });
  for (let i = 0; i < 25; i++) beat(0, 70 + i); await tick(); assert.equal(saved.length, 25);
  beat(0b100, 99); beat(0, 0); device.dispatchEvent(new Event('gattserverdisconnected')); await tick();
  assert.deepEqual(states, ['on', 'lost', 'on']); assert.equal(saved.length, 25);
  beat(0, 120); await s.stop(); assert.equal(saved.length, 26); assert.equal(saved.at(-1)[1], 120); assert.equal(states.at(-1), 'off');
  beat(0, 121); await s.flush(); assert.equal(saved.length, 26); assert.equal(new Set(saved.map(p => p[0])).size, 26);
});

const days = (n, make) => Array.from({ length: n }, (_, i) => { const id = addDays(today, i - n + 1); return record(id, 'Fitbit', make(i, id)); });
test('usual range: nothing before 14 nights, log HRV, own source only', () => {
  const steady = n => days(n, i => ({ resting: i === n - 1 ? 60 : 55 + i % 3, hrv: 50 * (i % 2 ? 1.2 : 1 / 1.2) }));
  assert.equal(range(steady(14), 'resting', today).state, 'counting'); assert.equal(range(steady(14), 'resting', today).low, undefined);
  const r = range(steady(15), 'resting', today); assert.deepEqual([r.state, r.side, r.have], ['outside', 'above', 14]);
  const h = range(steady(29), 'hrv', today); assert.equal(h.state, 'inside'); assert.ok(Math.abs(h.usual - 50) < .01 && Math.abs(h.high * h.low - 2500) < 1, 'even on the log scale');
  const mixed = steady(15).map((x, i) => i < 5 ? record(x.id, 'Apple Health', x) : x); assert.equal(range(mixed, 'hrv', today).state, 'counting', 'two devices are never one range');
  assert.equal(range(days(20, () => ({ resting: 55 })), 'resting', today).state, 'inside'); assert.equal(range(days(20, i => ({ resting: i === 19 ? 56 : 55 })), 'resting', today).state, 'inside', 'one beat is not a signal');
  assert.equal(range(steady(20), 'resting', addDays(today, 9)).state, 'none');
});

const sleepAt = (id, start, minutes = 450) => ({ start: `${start > '12' ? addDays(id, -1) : id}T${start}:00+00:00`, end: `${id}T08:00:00+00:00`, minutes });
test('sleep and bedtime: gaps are gaps, and midnight is not a cliff', () => {
  assert.equal(middleTime([1430, 10]), 0); assert.equal(middleTime([0, 720]), null); assert.equal(middleTime([600, 660]), 630);
  const list = days(28, (i, id) => ({ sleep: sleepAt(id, i === 25 ? '02:00' : i % 2 ? '23:50' : '00:10', i === 25 ? 300 : 450) })).filter(r => r.id !== addDays(today, -4)), s = summary({ ready: list, today });
  assert.equal(s.sleep.nights.length, 7); assert.equal(s.sleep.known, 6); assert.deepEqual(s.sleep.nights.map(n => n.minutes), [450, 450, null, 450, 300, 450, 450]); assert.equal(s.sleep.average, 425); assert.deepEqual(s.sleep.nights.filter(n => n.short).map(n => n.minutes), [300]);
  assert.deepEqual([s.bedtime.hit, s.bedtime.n], [5, 6]); assert.ok(['00:03', '00:04', '00:05'].includes(s.bedtime.usual), s.bedtime.usual);
  assert.equal(summary({ ready: list.slice(-5), today }).sleep.usual, null); assert.equal(summary({ today }).state, 'empty');
  assert.ok(!/score|stage|predict/i.test(JSON.stringify(s)));
});

test('habit: only nights after the pick, a missing night neither counts nor breaks it', () => {
  const since = addDays(today, -6), list = days(9, (i, id) => ({ sleep: sleepAt(id, ['23:00', '23:00', '23:00', '23:00', '23:20', '01:00', '23:00', '22:40', '23:10'][i]) }));
  const h = habitNights(list, { type: 'bedtime', target: 1380, since }, today); assert.deepEqual([h.n, h.done, h.run, h.best, h.finished], [6, 5, 3, 3, false]);
  const gone = habitNights(list.filter((_, i) => i !== 5), { type: 'bedtime', target: 1380, since }, today); assert.deepEqual([gone.n, gone.run, gone.finished], [5, 5, true]);
  assert.equal(habitNights(list, null, today), null); assert.equal(habitNights(list, { type: 'hours', target: 420, since: today }, today).n, 0);
});

test('sleep and calls: ten days of each, the night before the map, and no maps used to choose the job', () => {
  const job = { id: 'answer', title: 'Did you answer?' }, build = n => { const ready = days(n, (i, id) => ({ sleep: sleepAt(id, '00:00', i % 2 ? 450 : 330) })).map((r, i) => i % 3 === 0 ? { ...r, sleep: { ...r.sleep, minutes: 455 } } : r); return { ready, comms: ready.map(r => ({ id: r.id, at: `${r.id}T20:00:00Z`, job, counts: { answer: { n: 10, hit: r.sleep.minutes < 400 ? 4 : 6 } } })) }; };
  const few = build(20); assert.equal(sleepComms(few.ready, few.comms, today).state, 'counting');
  const many = build(40), k = sleepComms(many.ready, many.comms, today); assert.equal(k.state, 'known'); assert.ok(k.short.days >= 10 && k.short.hit === k.short.days * 4 && k.normal.hit === k.normal.days * 6);
  assert.equal(sleepComms(many.ready, many.comms.map(c => ({ ...c, picked: true })), today).short.n, 0);
  // Half past midnight on the last day: the sleep that ends that morning has not happened yet.
  const late = [{ ...many.comms.at(-1), at: `${today}T00:30:00Z` }], prev = many.ready.at(-2).sleep.minutes < 400, l = sleepComms(many.ready, late, today); assert.equal(l[prev ? 'short' : 'normal'].n, 10);
  assert.equal(sleepComms([], many.comms, today).state, 'none');
});

test('heart by fight: counts only fights with beats before and during', () => {
  const at = '2026-12-10T19:00:00Z', t0 = Date.parse(at) / 1000, points = Array.from({ length: 121 }, (_, i) => [t0 + i * 5, i * 5 >= 100 && i * 5 <= 150 ? 110 : 80]);
  const m = { id: 'm', at, map: 'Ilios', clock: { start: at, end: '2026-12-10T19:10:00Z', fights: [[100, 150], [300, 340], [5, 40]] } }, h = summary({ beats: [{ id: today, points }], comms: [m], today }).heart;
  assert.deepEqual([h.hit, h.n, h.low, h.high, h.fights.map(f => f.rose).join()], [1, 2, 80, 110, 'true,false,']);
  assert.equal(mapTimes({ at, lines: {} }), null); assert.equal(mapTimes({ at, fights: 6, lines: { a: [{ t: 300 }] } }).to, Date.parse(at) + 36e4); assert.equal(mapTimes({ at: 'x' }), null);
  assert.equal(summary({ beats: [{ id: today, points: points.slice(0, 11) }], comms: [m], today }).heart, null);
});

test('the made-up player fills every part of the page', () => {
  for (const day of ['2026-12-29', '2027-03-29', '2028-02-29']) { const s = summary({ ...demo(day), today: day }); assert.ok(s.sleep.known === 7 && s.bedtime.n === 7 && s.resting.low && s.hrv.low && s.heart.n >= 4 && s.habit.n && s.link.state === 'known', day); }
  assert.ok(demo(today).ready.every(r => r.source === 'Made up'));
  assert.ok(collector().result().ready.length === 0);
});

function fakeStore() {
  const kinds = { ready: new Map(), beats: new Map(), settings: new Map() }, later = f => new Promise((ok, no) => setImmediate(() => { try { ok(f()); } catch (e) { no(e); } }));
  return { kinds, puts: 0, full: Infinity, all: k => later(() => [...kinds[k].values()]), get: (k, id) => later(() => kinds[k].get(id)), clear: k => later(() => kinds[k].clear()), remove: (k, id) => later(() => kinds[k].delete(id)), put(k, r) { return later(() => { if (++this.puts > this.full) { this.full = Infinity; throw Object.assign(new Error('full'), { name: 'QuotaExceededError' }); } kinds[k].set(r.id, r); }); } };
}
const keep = s => keeper({ all: s.all, clear: s.clear, get: s.get, remove: s.remove, put: (...a) => s.put(...a) });
const many = source => ({ source, ready: days(60, () => ({ resting: 55 })).map(r => record(r.id, source, { resting: 55 })), beats: new Map([[today, [[60, 90]]]]) });
test('keeping: Delete or Disconnect in the middle of an import leaves nothing of it', async () => {
  for (const after of ['wipe', 'forget']) {
    const s = fakeStore(), k = keep(s); await k.add({ source: 'Apple Health', ready: [record(today, 'Apple Health', { resting: 61 })], beats: new Map() });
    const stop = new AbortController(), going = k.add(many('Fitbit'), stop.signal); while (s.puts < 20) await new Promise(setImmediate);
    stop.abort(new Error('stopped')); const done = k[after]('Fitbit'); await assert.rejects(going, /stopped/); await done;
    assert.deepEqual([...s.kinds.ready.values()].map(r => r.resting), after === 'wipe' ? [] : [61], after); assert.equal(s.kinds.beats.size, 0);
  }
  // Even an import nobody stopped is finished before the wipe, not after it.
  const s = fakeStore(), k = keep(s), going = k.add(many('Fitbit')); await k.wipe(); await going; assert.equal(s.kinds.ready.size + s.kinds.beats.size, 0);
  const full = fakeStore(); full.full = 10; await assert.rejects(keep(full).add(many('Fitbit')), { name: 'QuotaExceededError' }); assert.equal(full.kinds.ready.size, 0, 'all or nothing');
});
test('keeping: one source can still be taken out after the data went through a file', async () => {
  const r = mergeBeats(mergeBeats(undefined, today, 'Fitbit', [[1000, 80]]), today, 'Heart rate strap', [[5000, 120]]), n = mergeReady(record(today, 'Fitbit', { resting: 55 }), record(today, 'Apple Health', { hrv: 40 }));
  const own = readFile(writeFile({ player: 'x', maps: [], own: { beats: [r], ready: [n] } })).own; assert.deepEqual(own.beats[0], r);
  const s = fakeStore(); s.kinds.beats.set(today, own.beats[0]); s.kinds.ready.set(today, own.ready[0]); await keep(s).forget('Fitbit');
  assert.deepEqual(s.kinds.beats.get(today).points, [[5000, 120]]); assert.deepEqual([s.kinds.ready.get(today).resting, s.kinds.ready.get(today).hrv], [null, 40]);
  assert.equal(beatsWithout({ id: today, source: 'Heart rate strap + Fitbit', points: r.points }, 'Fitbit'), null, 'an older file does not say whose beats they are');
});
test('strap: a save that failed is reported, tried again, and called saved only then', async () => {
  let t = 0, broken = true; const line = new EventTarget(), device = new EventTarget(), told = [], stored = [], tick = () => new Promise(setImmediate);
  line.startNotifications = async () => {}; device.gatt = { connected: false, connect: async () => ({ getPrimaryService: async () => ({ getCharacteristic: async () => line }) }), disconnect() {} };
  const s = await connectStrap({ bluetooth: { requestDevice: async () => device }, onBeat() {}, onState: x => told.push(x), onSave: e => told.push(e ? e.name : 'saved'), save: async p => { if (broken) throw Object.assign(new Error('x'), { name: 'QuotaExceededError' }); stored.push(...p); }, now: () => t });
  const run = async n => { for (let i = 0; i < n; i++) { t += 1000; line.value = bytes(0, 90); line.dispatchEvent(new Event('characteristicvaluechanged')); await tick(); } };
  await run(19); assert.deepEqual(told, ['on']); await run(6); assert.deepEqual(told, ['on', 'QuotaExceededError']);
  broken = false; await run(20); assert.deepEqual(told.slice(2), ['saved']); assert.equal(stored.length, 40); await s.stop(); assert.deepEqual(told.slice(3), ['saved', 'off']); assert.equal(stored.length, 45);
});
