import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile as read } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname } from 'node:path';
import { test } from 'node:test';
import { MEASURES } from '../site/coach/measures.js';
import { progress } from '../site/coach/proof.js';
import { MAX_BYTES, merge, readFile, readKept, writeFile } from '../site/player/data.js';
import { DAY, sampleEyes, sampleFile } from '../site/player/sample.js';
import { build, chances, missing, parts, verdictOf } from '../site/player/view.js';

const text = x => JSON.stringify(x), sample = () => readFile(text(sampleFile()));
const map = (i, more = {}) => ({ id: `m${i}`, at: new Date(Date.UTC(2026, 0, 1 + i)).toISOString(), map: 'Ilios', hero: 'Ana', fights: 10, job: null, picked: false, counts: {}, times: {}, lines: {}, setups: [], ...more });
const file = (maps, more = {}) => text({ format: 'voice-stat-player', version: 1, player: 'Finch', made: '2026-01-01T00:00:00Z', maps, ...more });

test('a player file comes through whole', () => {
  const raw = sampleFile(), f = sample();
  assert.equal(f.player, 'Finch'); assert.equal(f.maps.length, 28); assert.equal(f.skipped, 0);
  f.maps.forEach((m, i) => { assert.deepEqual(m.counts, raw.maps[i].counts); assert.equal(m.picked, raw.maps[i].picked); for (const id of Object.keys(m.counts)) assert.ok(MEASURES[id], id); });
  assert.deepEqual(f.maps[0].lines.answer.map(l => l.to?.text), raw.maps[0].lines.answer.map(l => l.to?.text));
});

test('junk is refused in plain words', () => {
  for (const bad of ['', '   ', '{', 'hello', '[]', 'null', '42', text({ maps: [] }), text({ format: 'other', version: 1, maps: [] })]) assert.match(readFile(bad).error, /not a player file|empty/, bad);
  assert.match(readFile(file([], { version: 2 })).error, /newer bot/);
  for (const version of ['1', 0, 1.5, null]) assert.match(readFile(file([map(1)], { version })).error, /damaged/);
  assert.match(readFile(file('no')).error, /damaged/); assert.match(readFile(file([])).error, /no maps yet/); assert.match(readFile(file([1, {}, null])).error, /No map/);
});

test('odd fields are dropped and nothing sneaks onto a prototype', () => {
  const odd = map(1, { at: '2026-01-02', map: { a: 1 }, picked: 'yes', hero: 'A'.repeat(500), job: { id: 'constructor', title: 't' }, counts: { answer: { n: 3, hit: 9 }, when: { n: 4, hit: 2 }, if: { n: -1, hit: 0 }, lead: { n: 1.5, hit: 1 }, constructor: { n: 1, hit: 1 } }, lines: { when: [null, 7, { hit: 'yes', text: 5, fight: 1e9, t: -4 }], answer: 'x' }, times: { answer: [1, 'x', null, 2.5] }, setups: [null, { fight: 1, text: 'a\u202eb\nc' }] });
  const m = readFile(file([odd]).replace('"counts":{', '"counts":{"__proto__":{"n":1,"hit":1},')).maps[0];
  assert.deepEqual(m.counts, { when: { n: 4, hit: 2 } }); assert.equal(m.job, null); assert.equal(m.picked, false); assert.equal(m.map, ''); assert.equal(m.hero.length, 40);
  assert.deepEqual(m.lines.when, [{ hit: false, fight: null, t: null, text: '', by: '' }]); assert.deepEqual(m.times.answer, [1, 2.5]); assert.equal(m.setups[1]?.text ?? m.setups[0].text, 'a b c'); assert.equal({}.n, undefined);
  assert.ok(build([m]));
});

test('the same map twice is one map, and a new file replaces it', () => {
  const old = readFile(file([map(1), map(2, { counts: { answer: { n: 2, hit: 1 } } })])).maps, fresh = readFile(file([map(2, { counts: { answer: { n: 3, hit: 3 } } }), map(0), map(0)])).maps;
  const m = merge(old, fresh);
  assert.deepEqual(m.maps.map(x => x.id), ['m0', 'm1', 'm2']); assert.deepEqual([m.added, m.again], [1, 1]); assert.equal(m.maps[2].counts.answer.n, 3);
  assert.deepEqual(merge(m.maps, m.maps).maps, m.maps);
});

test('my own copy opens again, private parts too, and strange private parts do not', () => {
  const ready = [{ id: '2026-01-02', sleep: { start: '2026-01-01T23:30:00+01:00', end: '2026-01-02T07:00:00+01:00', minutes: 430 }, resting: 58, hrv: null, source: 'Watch', from: { sleep: 'Watch' } }], beats = [{ id: '2026-01-02', source: 'Strap', points: [[1767312000, 90]] }], eyes = [sampleEyes()];
  const back = readFile(writeFile({ player: 'Finch', maps: sample().maps, own: { ready, beats, eyes } }));
  assert.deepEqual(back.maps, sample().maps); assert.deepEqual(back.own, { ready, beats, eyes });
  const bad = readFile(file([map(1)], { own: { ready: [{ id: 'x' }, { id: '2026-01-02', resting: 'fast', sleep: { minutes: -4 } }], beats: [{ id: '2026-01-02', points: [['a', 1], [1, 9999]] }], eyes: [{ id: 'e' }, 4] } })).own;
  assert.deepEqual(bad.ready, [{ id: '2026-01-02', sleep: null, resting: null, hrv: null, source: '' }]); assert.deepEqual(bad.beats[0].points, []); assert.deepEqual(bad.eyes, []);
});

test('the season shows one that stuck, one that did not move and one just starting', () => {
  const v = build(sample().maps), by = Object.fromEntries(v.objectives.map(o => [o.id, o]));
  assert.deepEqual(v.objectives.map(o => [o.id, o.mark]), [['when', 'stuck'], ['if', 'same'], ['answer', 'start']]);
  assert.deepEqual([v.current.id, v.current.p.before, v.current.p.need, v.hero], ['answer', { hit: 11, n: 24 }, 16, 'Kiriko']);
  assert.equal(v.shown.id, 'when'); assert.equal(verdictOf(by.when).plate, 'Improved'); assert.equal(verdictOf(by.if).plate, 'No clear change'); assert.equal(verdictOf(by.answer).plate, 'Counting');
});

test('every number has its lines: same chances, same hits', () => {
  const v = build(sample().maps), same = (list, c, id) => { const l = chances(list, id); assert.deepEqual([l.length, l.filter(x => x.hit).length], [c.n, c.hit], id); };
  for (const o of v.objectives) for (const k of ['before', 'now', 'stick']) if (o.p[k]) same(o.maps[k], o.p[k], o.id);
  for (const p of [...v.comms, ...v.play, ...v.mix]) { same(p.maps, p, p.id); assert.equal(p.trend.reduce((n, t) => n + t.n, 0), p.n); }
  // Lines the bot left out of an old map are still counted, and too many lines do not add chances.
  assert.equal(chances([map(1, { counts: { when: { n: 5, hit: 2 } }, lines: { when: [{ hit: true, text: 'a' }, { hit: true, text: 'b' }, { hit: true, text: 'c' }] } })], 'when').length, 5);
});

test('the lines belong to the maps proof.js counted, over many random seasons', () => {
  let seed = 5; const roll = n => (seed = seed * 48271 % 2147483647) % n;
  for (let k = 0; k < 40; k++) {
    let job = null;
    const maps = Array.from({ length: 10 + roll(30) }, (_, i) => { const picked = roll(6) === 0; if (picked) job = { id: ['when', 'answer'][roll(2)], title: 't', say: 's' }; const n = roll(14); return map(i, { job, picked, counts: { when: { n, hit: roll(n + 1) } } }); });
    const p = progress(maps, 'when'), inside = parts(maps, p);
    for (const part of ['before', 'now', 'stick']) { const c = inside[part].map(m => m.counts.when); assert.deepEqual([c.reduce((a, x) => a + x.n, 0), c.reduce((a, x) => a + x.hit, 0)], [p[part]?.n || 0, p[part]?.hit || 0], `${k} ${part}`); }
  }
});

test('no chance is never a zero, and one map or none is fine', () => {
  assert.equal(build([]), null);
  const v = build([map(1, { job: { id: 'answer', title: 'Answer', say: 'Got it.' }, picked: true })]);
  assert.ok([...v.comms, ...v.play].every(p => p.n === 0 && p.trend.every(t => t.share === null))); assert.equal(v.current.p.phase, 'start'); assert.ok(verdictOf(v.current).text);
  assert.equal(build([map(1, { job: { id: 'unknown', title: 'x', say: '' } })]).current, null);
});

test('worse is said plainly', () => {
  const job = { id: 'when', title: 'Say what you wait for', say: 's' }, hits = [8, 9, 8, 9, 5, 2, 1, 2, 3, 2];
  const v = build(hits.map((hit, i) => map(i, { job: i < 4 ? null : job, picked: i === 4, counts: { when: { n: 10, hit } } }))), said = verdictOf(v.shown);
  assert.equal(said.plate, 'Worse'); assert.match(said.text, /About 2 in 10 now\. It was 9 in 10\./); assert.ok(!/bad|fail|poor/i.test(Object.values(said).join(' ')));
});

test('a trimmed file never takes away lines that are already here', () => {
  const lines = { when: [{ hit: true, fight: 1, t: 5, text: 'When Rein swings.', by: 'finch_2' }] }, counts = { when: { n: 2, hit: 1 } }, full = map(1, { counts, lines, me: 'finch_2' });
  const old = readKept([full]), lean = readKept([map(1, { counts, job: { id: 'when', title: 'New', say: '' } })]), m = merge(old, lean).maps[0];
  assert.deepEqual([m.lines, m.me, m.job.title], [old[0].lines, 'finch_2', 'New']);
  // Other counts are another reading of the map: old lines would not belong to them.
  assert.deepEqual(merge(old, readKept([map(1, { counts: { when: { n: 3, hit: 1 } } })])).maps[0].lines, {});
  assert.equal(merge(old, readKept([map(1, { counts, lines: { when: [] } })])).maps[0].lines.when.length, 0);
});

test('what is on the device has no limit, a file does and says so', () => {
  const many = readKept(Array.from({ length: 3500 }, (_, i) => map(i, { counts: { when: { n: 1, hit: 1 } }, lines: { when: [{ hit: true, text: 'x'.repeat(300) }], if: Array(20).fill({ hit: false, text: 'y'.repeat(300) }) } })));
  assert.equal(many.length, 3500); assert.ok(MAX_BYTES >= 2e8);
  const copy = writeFile({ player: 'F', maps: many.slice(0, 3000), own: {} }); assert.ok(copy.length > 18e6); assert.equal(readFile(copy).maps.length, 3000);
  assert.match(readFile('x'.repeat(MAX_BYTES + 1)).error, /over 200 MB.*Nothing was changed/);
});

test('missing evenings and the reason behind no answer are said in one line', () => {
  assert.deepEqual([missing({ need: 16, needEvenings: 0 }), missing({ need: 1, needEvenings: 2 }), missing({ need: 1, needEvenings: 0 }), missing({ need: 9, needEvenings: 1 })], ['16 more chances', '2 more evenings', '1 more chance', '9 more chances over 1 more evening']);
  const job = { id: 'when', title: 'x', say: 's' }, one = Array.from({ length: 6 }, (_, i) => map(i, { at: new Date(Date.UTC(2026, 0, i ? 2 + (i > 3) : 1, 18, i * 20)).toISOString(), job, picked: !i, counts: { when: { n: 10, hit: 4 } } }));
  assert.match(verdictOf(build(one).current).text, /^2 more evenings/);
  const moved = Array.from({ length: 9 }, (_, i) => map(i, { hero: i < 5 ? 'Ana' : 'Juno', job: i < 4 ? null : job, picked: i === 4, counts: { when: { n: 10, hit: i < 5 ? 2 : 9 } } })), o = build(moved).shown;
  assert.equal(o.p.why, 'heroes'); assert.match(verdictOf(o).next, /other heroes/); assert.equal(verdictOf(o).plate, 'No clear change');
});

test('your own lines carry the name you had on that map', () => {
  const m = readFile(file([map(1, { me: 'finch_2', counts: { when: { n: 1, hit: 1 } }, lines: { when: [{ hit: true, text: 'a', by: 'finch_2' }] } }), map(2)])).maps;
  assert.equal(chances(m, 'when')[0].me, 'finch_2'); assert.equal(m[1].me, undefined);
});

/* ---------- The page itself, when a browser is there ---------- */
let chromium = null;
for (const from of [import.meta.url, 'file:///opt/node-tools/x.js']) try { chromium ||= createRequire(from)('playwright').chromium; } catch { /* not installed here */ }
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2', '.json': 'application/json' };

test('the page: example, file, evidence, junk, another player, reload, delete', { skip: !chromium && 'Playwright is not installed', timeout: 90000 }, async t => {
  const server = createServer(async (q, r) => { let p = new URL(q.url, 'http://x').pathname; if (p.endsWith('/')) p += 'index.html'; if (p === '/site-config.json') { r.writeHead(200, { 'Content-Type': 'application/json' }); return r.end('{}'); } try { const b = await read(new URL(`../site${p}`, import.meta.url)); r.writeHead(200, { 'Content-Type': TYPES[extname(p)] || 'text/plain' }); r.end(b); } catch { r.writeHead(404); r.end(); } });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch(); t.after(async () => { await browser.close(); server.close(); });
  const page = await browser.newPage({ viewport: { width: 420, height: 912 } }), wrong = [], base = `http://127.0.0.1:${server.address().port}`;
  page.on('pageerror', e => wrong.push(e.message)); page.on('console', m => { if (/Content Security Policy/i.test(m.text())) wrong.push(m.text()); }); page.on('request', q => { if (!/^(?:blob|data):/.test(q.url()) && !q.url().startsWith(base)) wrong.push(q.url()); });
  await page.goto(`${base}/player/`); await page.waitForSelector('body.loaded');
  const open = body => page.setInputFiles('#file', { name: 'me.json', mimeType: 'application/json', buffer: Buffer.from(body) }), said = want => page.waitForFunction(w => document.querySelector('#said').textContent.includes(w), want);
  const kept = kind => page.evaluate(async k => (await (await import('./store.js')).all(k)).length, kind), wide = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

  // The made-up season has to be the same in every browser as it is here.
  assert.equal(await page.evaluate(async () => { const { sampleFile } = await import('./sample.js'); return new Set(Array.from({ length: 5 }, () => JSON.stringify(sampleFile()))).size === 1 && JSON.stringify(sampleFile()); }), text(sampleFile()));
  await page.click('#stage .plain'); await page.waitForSelector('#example:not([hidden])');
  assert.equal(await page.textContent('#stage .count b'), '11'); assert.equal(await page.textContent('#proof .kicker'), 'Improved');
  assert.equal(await kept('comms'), 0); assert.equal(await kept('ready'), 0); assert.ok(await page.isHidden('#save'));
  for (const width of [320, 420, 1280]) { await page.setViewportSize({ width, height: 800 }); assert.ok(await wide(), `sideways scroll at ${width}`); }
  await page.click('.leg.same'); assert.equal(await page.textContent('#proof .kicker'), 'No clear change');
  await page.click('#leave'); assert.ok(await page.isHidden('#season'));

  await open('not json'); await said('not a player file'); assert.equal(await kept('comms'), 0);
  const evil = '<img src=x onerror="window.owned=1">', maps = sampleFile().maps.map(m => ({ ...m, map: m.id.endsWith('-28') ? evil : m.map, lines: { ...m.lines, answer: m.lines.answer?.map(l => ({ ...l, text: evil, by: evil })) } }));
  await open(text({ ...sampleFile(), player: evil, maps })); await said('28 maps added'); assert.equal(await kept('comms'), 28);
  await open(text({ ...sampleFile(), player: evil, maps })); await said('28 already here'); assert.equal(await kept('comms'), 28);
  await page.click('#stage .count'); assert.ok(await page.isVisible('#sheet'));
  assert.equal(await page.locator('#sheet-list li').count(), 24); assert.ok((await page.textContent('#sheet-list')).includes(evil));
  await page.click('#sheet-switch [data-want=hit]'); assert.equal(await page.locator('#sheet-list li').count(), 11);
  await page.keyboard.press('Escape'); assert.ok(await page.evaluate(() => document.activeElement.matches('#stage .count')));
  await page.click('#proof .was'); assert.ok(await page.locator('#sheet-list small:text-is("You")').count() > 0, 'own lines say You under another file name'); await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => window.owned), undefined); assert.equal(await page.locator('main img[src="x"]').count(), 0);

  // Someone else's file: everything about the first player goes, or nothing does. A coach code in this browser is not theirs to lose.
  await page.evaluate(async () => { const s = await import('./store.js'), { newKey } = await import('./share.js'), { sampleEyes } = await import('./sample.js'), code = (await newKey()).code; await s.put('ready', { id: '2026-12-14', sleep: null, resting: 60, hrv: null, source: 'Watch' }); await s.put('beats', { id: '2026-12-14', source: 'Strap', points: [[1, 80]] }); await s.put('eyes', sampleEyes()); await s.put('settings', { id: 'ready', adult: true, habit: { type: 'hours' } }); await s.put('settings', { id: 'eyes-drills', runs: [1] }); await s.put('settings', { id: 'coach', code, name: 'Robin', player: 'x', items: { sleep: true } }); await s.put('settings', { id: 'coach-key', ...await newKey() }); });
  await page.reload(); await page.waitForSelector('body.loaded'); const ids = () => page.evaluate(async () => (await (await import('./store.js')).all('settings')).map(x => x.id));
  const tern = text({ ...sampleFile(), player: 'Tern', maps: sampleFile().maps.slice(0, 3).map(m => ({ ...m, id: `t-${m.id}` })) });
  await open(tern); await page.waitForSelector('#ask:not([hidden])'); assert.match(await page.textContent('#ask p'), /maps, sleep, heart, eye data from this device and stops sharing with Robin/);
  await page.click('#ask button:has-text("Leave it")'); assert.deepEqual([await kept('comms'), await kept('ready'), (await ids()).length], [28, 1, 5]);
  await open(tern); await page.click('#ask button:has-text("Show Tern")'); await said('3 maps added');
  assert.deepEqual([await kept('comms'), await kept('ready'), await kept('beats'), await kept('eyes')], [3, 0, 0, 0]); assert.deepEqual((await ids()).sort(), ['coach-key', 'player']);
  await page.reload(); await page.waitForSelector('body.loaded'); assert.match(await page.textContent('#kept'), /3 maps from Tern/); assert.equal(await page.textContent('#ready .kicker'), 'Only you see this');
  const [down] = await Promise.all([page.waitForEvent('download'), page.click('#save')]); assert.equal(readFile(await read(await down.path(), 'utf8')).maps.length, 3);
  await page.click('#wipe'); await page.waitForSelector('#ask:not([hidden])'); assert.match(await page.textContent('#ask p'), /Your own coach code/); assert.equal(await kept('comms'), 3);
  await page.click('#ask button:has-text("Yes, delete it all")'); await said('Deleted'); assert.equal(await kept('comms'), 0); assert.deepEqual(await ids(), ['coach-key']); assert.ok(await page.isVisible('#stage .go'));
  await open(tern); await said('3 maps added'); await page.click('#wipe'); await page.click('#ask button:has-text("my coach code")'); await said('Deleted'); assert.deepEqual(await ids(), []);
  assert.deepEqual(wrong, []);
});
