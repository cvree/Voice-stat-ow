import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile as read } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname } from 'node:path';
import { test } from 'node:test';
import { readFile } from '../site/player/data.js';
import { sampleEyes, sampleFile } from '../site/player/sample.js';
import { choose, digits, filled, newKey, open, readCode, seal, whoSees } from '../site/player/share.js';
import { demo } from '../site/ready/demo.js';

const NOW = new Date('2026-12-14T21:00:00Z'), later = days => new Date(NOW.getTime() + days * 864e5), text = JSON.stringify;
const d = demo('2026-12-14'), clock = d.comms.at(-1);
const maps = [...readFile(text(sampleFile())).maps.map((m, i) => ({ ...m, lines: { when: [{ hit: true, text: `SECRET-LINE-${i}`, by: 'Orca' }] }, setups: [{ fight: 1, text: 'SECRET-LINE' }] })), readFile(text({ ...sampleFile(), maps: [{ ...clock, id: 'SECRET-ID' }] })).maps[0]];
const data = { maps, ready: d.ready, beats: d.beats, eyes: [{ ...sampleEyes(), track: { hz: 10, v: [777123] }, game: 'SECRET-FILM', check: { mean: .05, pass: true } }], settings: 'SECRET-TOKEN' };
const all = { sleep: true, heart: true, eyes: true, comms: true }, only = k => ({ sleep: false, heart: false, eyes: false, comms: false, [k]: true });

test('round trip: the coach opens what the player chose', async () => {
  const coach = await newKey(), file = await seal(choose(data, all, 'Finch', NOW), await readCode(`Hi! https://x.test/player/#coach=${coach.code}`), NOW), x = await open(file, coach, NOW);
  assert.equal(coach.private.extractable, false); await assert.rejects(crypto.subtle.exportKey('pkcs8', coach.private));
  assert.equal(x.name, 'Finch'); assert.equal(x.made, NOW.toISOString()); assert.deepEqual(x.items, ['sleep', 'heart', 'eyes', 'comms']);
  assert.equal(x.eyes[0].measures.hudChecks.hit, 21); assert.ok(x.heart.n >= 4 && x.heart.points.length > 50); assert.equal(x.maps.at(-1).counts.answer.n, clock.counts.answer.n);
  const old = d.ready.at(-1); assert.deepEqual([x.ready.at(-1).sleep.minutes, x.ready.at(-1).resting, x.ready.at(-1).hrv], [old.sleep.minutes, old.resting, old.hrv]);
  assert.ok(!file.includes('Finch') && !file.includes('minutes')); assert.notEqual(file, await seal(choose(data, all, 'Finch', NOW), coach.code, NOW));
});

test('only what is switched on, only 28 days, never quotes, film, track or times of night', () => {
  for (const k of Object.keys(all)) {
    const c = choose(data, only(k), 'Finch', NOW), s = text(c);
    assert.deepEqual(c.items, [k]); assert.deepEqual(filled(c), [k]);
    assert.equal('maps' in c, k === 'comms'); assert.equal('eyes' in c, k === 'eyes'); assert.equal('heart' in c, k === 'heart'); assert.equal('ready' in c, k === 'sleep' || k === 'heart');
    if (k === 'sleep') assert.ok(c.ready.every(r => r.resting === null && r.hrv === null && r.sleep.minutes) && !/23:|00:|from/.test(s));
    if (k === 'heart') assert.ok(c.ready.every(r => r.sleep === null && r.resting));
  }
  const c = choose(data, all, 'Finch', NOW); assert.ok(!/SECRET|777123|"hz"|"setups"|"lines"|made-up/.test(text(c)), text(c).match(/SECRET[\w-]*|"hz"|"setups"|"lines"|made-up/)?.[0]);
  assert.equal(c.ready.length, 28); assert.equal(c.ready[0].id, '2026-11-17'); assert.ok(c.maps.every(m => Date.parse(m.at) > NOW - 28 * 864e5));
  assert.equal(choose(data, all, 'F', later(20)).maps.length < c.maps.length, true); assert.deepEqual(filled(choose(data, all, 'F', later(60))), []);
  assert.deepEqual(choose(data, {}, 'F', NOW).items, []); assert.deepEqual(choose(data, { sleep: 'yes', heart: 1 }, 'F', NOW).items, []);
});

test('another coach cannot open it, whatever the outside says', async () => {
  const a = await newKey(), b = await newKey(), file = await seal(choose(data, all, 'Finch', NOW), a.code, NOW);
  await assert.rejects(open(file, b, NOW), /another coach/);
  await assert.rejects(open(text({ ...JSON.parse(file), to: await digits(b.code) }), b, NOW), /changed or damaged/);
  assert.notEqual(await digits(a.code), await digits(b.code)); assert.match(await digits(a.code), /^\d{4}( \d{4}){3}$/);
});

test('any change to the file is noticed', async () => {
  const c = await newKey(), f = JSON.parse(await seal(choose(data, all, 'Finch', NOW), c.code, NOW)), flip = s => (s[5] === 'A' ? 'B' : 'A') + s.slice(1), other = await newKey();
  for (const change of [{ made: later(1).toISOString() }, { made: later(-1).toISOString() }, { data: flip(f.data) }, { data: f.data.slice(0, -4) }, { iv: flip(f.iv) }, { iv: '' }, { from: other.code }, { from: 'x' }, { from: null }, { data: 5 }]) await assert.rejects(open(text({ ...f, ...change }), c, NOW), /changed or damaged/, text(Object.keys(change)));
  await assert.rejects(open(text({ ...f, version: 2 }), c, NOW), /newer page/); await assert.rejects(open(text({ ...f, version: 0 }), c, NOW), /damaged/); await assert.rejects(open(text({ ...f, made: 'soon' }), c, NOW), /damaged/);
  for (const junk of ['', 'x', '[]', 'null', '{}', text(sampleFile())]) await assert.rejects(open(junk, c, NOW), /not an update/);
});

test('an old file is refused, and so is one from the future', async () => {
  const c = await newKey(), file = await seal(choose(data, all, 'Finch', NOW), c.code, NOW);
  assert.ok(await open(file, c, later(27.9))); await assert.rejects(open(file, c, later(28.1)), /28 days old/); await assert.rejects(open(file, c, later(-3)), /future/);
});

test('a sender who lies inside the file still gets only clean fields through', async () => {
  const c = await newKey(), evil = { name: '<img src=x>'.repeat(20), day: '1999-01-01', items: ['sleep', 'admin'], maps: [{ id: 'x' }], ready: [{ id: '2026-12-14', sleep: { minutes: 400 }, resting: 60 }, { id: '../' }], heart: { seconds: 60, points: [[0, 80], [5, 90]] }, eyes: [{ id: 'e', at: NOW.toISOString(), measures: {} }] };
  const x = await open(await seal(evil, c.code, NOW), c, NOW);
  assert.deepEqual([x.items, x.maps, x.heart, x.eyes, x.ready.length, x.ready[0].resting], [['sleep'], [], null, [], 1, null]); assert.equal(x.name.length, 60); assert.notEqual(x.today, '1999-01-01');
  assert.ok(await open(await seal(null, c.code, NOW), c, NOW));
});

test('codes and labels', async () => {
  for (const bad of ['', 'hello', 'A'.repeat(87), null, 'https://x.test/#coach=abc']) await assert.rejects(readCode(bad), /not a coach code/);
  const a = items => ({ name: 'Robin', items });
  assert.deepEqual([whoSees(null, 'ready'), whoSees(a(only('comms')), 'ready'), whoSees(a(only('sleep')), 'ready'), whoSees(a(all), 'ready'), whoSees(a(all), 'eyes'), whoSees(a(only('sleep')), 'eyes')], ['Only you see this', 'Only you see this', 'You and Robin see your sleep', 'You and Robin see this', 'You and Robin see this', 'Only you see this']);
});

/* ---------- Both pages, in two browsers ---------- */
let chromium = null;
for (const from of [import.meta.url, 'file:///opt/node-tools/x.js']) try { chromium ||= createRequire(from)('playwright').chromium; } catch { /* not installed here */ }
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2', '.json': 'application/json' };

test('player and coach: code, switches, age, update, second coach, taking back', { skip: !chromium && 'Playwright is not installed', timeout: 90000 }, async t => {
  const server = createServer(async (q, r) => { let p = new URL(q.url, 'http://x').pathname; if (p.endsWith('/')) p += 'index.html'; if (p === '/site-config.json') { r.writeHead(200, { 'Content-Type': 'application/json' }); return r.end('{}'); } try { const b = await read(new URL(`../site${p}`, import.meta.url)); r.writeHead(200, { 'Content-Type': TYPES[extname(p)] || 'text/plain' }); r.end(b); } catch { r.writeHead(404); r.end(); } });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch(), base = `http://127.0.0.1:${server.address().port}/player/`, wrong = []; t.after(async () => { await browser.close(); server.close(); });
  const visit = async (path = '') => { const page = await (await browser.newContext({ viewport: { width: 420, height: 912 }, acceptDownloads: true })).newPage(); page.on('pageerror', e => wrong.push(e.message)); page.on('console', m => { if (/Content Security Policy/i.test(m.text())) wrong.push(m.text()); }); page.on('request', q => { if (!/^(?:blob|data):/.test(q.url()) && !q.url().startsWith(base.replace('player/', ''))) wrong.push(q.url()); }); await page.goto(base + path); await page.waitForSelector('body.loaded'); return page; };
  const says = (page, id, want) => page.waitForFunction(([id, w]) => document.querySelector(id).textContent.includes(w), [id, want]), store = (page, id) => page.evaluate(async id => { const r = await (await import(new URL(location.pathname.includes('coach') ? '../store.js' : './store.js', location.href))).get('settings', id); return r && { ...r, private: r.private?.extractable }; }, id);
  const coachWith = async () => { const page = await visit('coach/'); await page.click('#key .go'); await page.waitForSelector('.digits'); return { page, ...(await store(page, 'coach-key')) }; };
  const one = await coachWith(), two = await coachWith(), player = await visit(); assert.equal(one.private, false);

  // This player has fresh nights, eyes and maps, all made up.
  await player.evaluate(async () => { const s = await import('./store.js'), { demo } = await import('../ready/demo.js'), { sampleEyes, sampleFile } = await import('./sample.js'), { localDay } = await import('./share.js'), d = demo(localDay()); for (const r of d.ready) await s.put('ready', r); for (const r of d.beats) await s.put('beats', r); for (const m of d.comms) await s.put('comms', { ...m, lines: { answer: [{ hit: true, text: 'SECRET' }] } }); await s.put('eyes', { ...sampleEyes(), at: new Date().toISOString() }); await s.put('settings', { id: 'player', name: 'Finch' }); });
  await player.goto(`${base}?1#coach=${one.code}`); await player.waitForSelector('.digits'); assert.ok(!player.url().includes('#')); assert.equal(await player.textContent('.digits'), await one.page.textContent('.digits'));
  assert.equal(await player.locator('[role=switch][aria-checked=true]').count(), 0);
  await player.fill('.field input >> nth=0', 'Robin'); await player.click('#share .tools .go'); await says(player, '#share-said', 'at least one');
  const flip = name => player.click(`[role=switch]:has-text("${name}")`);
  await flip('Sleep'); await player.click('#share-ask button:has-text("No")'); assert.equal(await player.getAttribute('[role=switch]:has-text("Sleep")', 'aria-checked'), 'false');
  await flip('Sleep'); await player.click('#share-ask button:has-text("Yes")'); await player.waitForSelector('[role=switch][aria-checked=true]'); await flip('Eyes');
  await player.click('#share .tools .go'); await says(player, '#share-title', 'Robin'); assert.equal(await player.textContent('#ready .kicker'), 'You and Robin see your sleep'); assert.equal(await player.textContent('#eyes .kicker'), 'You and Robin see this');

  const update = async () => { const [down] = await Promise.all([player.waitForEvent('download'), player.click('#share .tools .go')]); return { name: down.suggestedFilename(), path: await down.path() }; };
  const first = await update(); assert.match(first.name, /^voice-stat-update-\d{4}-\d{2}-\d{2}\.json$/);
  await one.page.setInputFiles('#file', first.path); await says(one.page, '#shared-title', 'Shared by Finch');
  assert.ok(await one.page.isVisible('#ready .nights')); assert.ok(await one.page.isVisible('#eyes .count')); assert.ok(await one.page.isHidden('#comms')); assert.equal(await one.page.locator('#ready svg').count(), 0); assert.ok(!/Resting|HRV/.test(await one.page.textContent('#view')));
  assert.deepEqual(await one.page.evaluate(async () => { const s = await import(new URL('../store.js', location.href)); return Promise.all(['comms', 'ready', 'beats', 'eyes'].map(async k => (await s.all(k)).length)); }), [0, 0, 0, 0]);
  await two.page.setInputFiles('#file', first.path); await says(two.page, '#said', 'another coach'); assert.ok(await two.page.isHidden('#view'));

  await player.goto(`${base.replace('player/', 'ready/')}`); await says(player, '#who', 'You and Robin see your sleep'); await player.goto(`${base.replace('player/', 'eyes/')}`); await says(player, '#who', 'You and Robin see this');
  await player.goto(base); await player.waitForSelector('body.loaded');
  await player.click('.swap summary'); await player.fill('.swap input', two.code); await player.click('.swap .go'); await says(player, '#share-title', 'Is this');
  assert.equal(await player.locator('[role=switch][aria-checked=true]').count(), 0); await player.fill('.field input >> nth=0', 'Sam'); await flip('Heart'); await flip('Call counts');
  await player.click('#share-body .tools .go'); assert.equal((await store(player, 'coach')).name, 'Robin'); await player.click('#share-ask button:has-text("change")'); await says(player, '#share-title', 'Sam');
  const second = await update(); await two.page.setInputFiles('#file', second.path); await says(two.page, '#shared-title', 'Finch'); assert.ok(await two.page.isVisible('#comms')); assert.ok(await two.page.isVisible('#ready svg')); assert.equal(await two.page.locator('#ready .nights').count(), 0); assert.ok(await two.page.isHidden('#eyes')); assert.ok(!(await two.page.textContent('#view')).includes('SECRET'));
  await one.page.setInputFiles('#file', second.path); await says(one.page, '#said', 'another coach'); assert.equal(await one.page.textContent('#ready'), '');
  for (const page of [player, two.page]) for (const width of [320, 420, 1280]) { await page.setViewportSize({ width, height: 800 }); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `sideways scroll at ${width}`); }

  await player.click('#share-body .danger'); assert.match(await player.textContent('#share-ask'), /cannot erase what they already opened/); await player.click('#share-ask button:has-text("Yes")'); await says(player, '#share-title', 'Share with one coach');
  assert.equal(await store(player, 'coach'), undefined); assert.equal(await player.textContent('#ready .kicker'), 'Only you see this');
  assert.match(await player.evaluate(async () => { try { await (await import('./share.js')).makeUpdate(); return 'made one'; } catch (e) { return e.message; } }), /No coach/);
  assert.deepEqual(wrong, []);
});
