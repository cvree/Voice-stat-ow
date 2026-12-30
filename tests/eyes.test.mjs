import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { cameraError, cardToWidth, CHECK, csv, DOTS, drillPlan, glide, inchesToWidth, KIND, lookedAt, mouseSample, NINE, offBy, pack, placed, QUICK, random, readSession, scoreDrill, session, toScreen, toView, unpack, at } from '../site/eyes/kit.js';
import { check, fit, predict, zoneAt, ZONES } from '../site/eyes/gaze.js';

const hold = (x, y, from, to, step = 33) => { const out = []; for (let t = from; t < to; t += step) out.push({ t, x, y, ok: true }); return out; };

test('check points are new points, away from every calibration dot', () => {
  for (const c of CHECK) for (const d of DOTS) assert.ok(Math.hypot(c.x - d.x, c.y - d.y) > .08, `${c.x},${c.y} sits on a dot`);
  assert.equal(DOTS.length, 13); assert.equal(NINE.length, 9); assert.equal(QUICK.length, 5);
  for (let u = 0; u <= 1; u += .01) { const p = glide(u); assert.ok(p.x > .02 && p.x < .98 && p.y > .02 && p.y < .98); }
});

test('a bank card or a monitor size gives centimetres', () => {
  assert.ok(Math.abs(inchesToWidth(24) - 53.1) < .1);
  assert.ok(Math.abs(cardToWidth(1920 * 8.56 / 53.1, 1920) - 53.1) < .01);
  assert.equal(offBy(.056, 53.1), 'Off by about 3 cm');
  assert.equal(offBy(.005, 53.1), 'Off by less than 1 cm');
  assert.equal(offBy(null, 53.1), 'Not measured');
});

test('screen and page fractions go both ways outside fullscreen', () => {
  const e = { sw: 1920, sh: 1080, x: 100, y: 180, w: 1200, h: 700 }, p = toScreen({ x: .25, y: .5 }, e), back = toView(p, e);
  assert.ok(Math.abs(p.x - 400 / 1920) < 1e-9); assert.ok(Math.abs(back.x - .25) < 1e-9 && Math.abs(back.y - .5) < 1e-9);
});

test('a practice fight has nine things in a mixed order with room to react', () => {
  for (let seed = 1; seed < 60; seed++) {
    const { events, length } = drillPlan(seed), kinds = events.map(e => e.kind);
    assert.equal(events.length, 9); assert.equal(kinds.filter(k => k === 'killfeed').length, 4); assert.equal(kinds.filter(k => k === 'ult').length, 3);
    events.forEach((e, i) => { if (i) assert.ok(e.at - events[i - 1].at >= 3400); if (i > 1) assert.ok(!(kinds[i] === kinds[i - 1] && kinds[i] === kinds[i - 2])); });
    assert.ok(length >= events.at(-1).at + 2000 && length < 55000);
  }
  assert.deepEqual(drillPlan(7), drillPlan(7));
});

test('a look counts when it lands in time and rests', () => {
  const e = { kind: 'killfeed', at: 1000 };
  assert.deepEqual(lookedAt(e, [...hold(.5, .5, 0, 1600), ...hold(.88, .1, 1600, 2200)]), { ms: 600 });
  assert.equal(lookedAt(e, hold(.5, .5, 0, 4000)), null, 'never went there');
  assert.equal(lookedAt(e, [...hold(.5, .5, 0, 3200), ...hold(.88, .1, 3200, 4000)]), null, 'too late');
  assert.equal(lookedAt(e, [...hold(.5, .5, 0, 1600), ...hold(.88, .1, 1600, 1660), ...hold(.5, .5, 1660, 4000)]), null, 'only passed through');
  assert.deepEqual(lookedAt(e, hold(.88, .1, 0, 3000)), { ms: null }, 'already there: a hit with no reaction time');
});
test('a blink on the way does not lose the look, a long gap does', () => {
  const e = { kind: 'killfeed', at: 1000 }, blink = { t: 1660, x: undefined, y: undefined, ok: false };
  assert.ok(lookedAt(e, [...hold(.88, .1, 1600, 1650), blink, ...hold(.88, .1, 1760, 1800)]));
  assert.equal(lookedAt(e, [...hold(.88, .1, 1600, 1650), ...hold(.88, .1, 2000, 2050)]), null);
});

test('the count is hits of chances, and a hidden face makes it not count', () => {
  const plan = drillPlan(3), track = []; let t = 0;
  for (const e of plan.events) { const z = KIND[e.kind].zone; track.push(...hold(.5, .5, t, e.at + 500)); if (e.kind === 'killfeed') track.push(...hold((z.x0 + z.x1) / 2, (z.y0 + z.y1) / 2, e.at + 500, e.at + 900)); else track.push(...hold(.5, .5, e.at + 500, e.at + 900)); t = e.at + 900; }
  const r = scoreDrill(plan, track);
  assert.equal(`${r.hit} of ${r.n}`, '4 of 9'); assert.deepEqual(r.kinds['Kill feed'], { n: 4, hit: 4 }); assert.equal(r.kinds['Ult ready'].hit, 0); assert.ok(r.ms >= 490 && r.ms <= 560); assert.equal(r.counts, true);
  assert.equal(scoreDrill(plan, track.map((p, i) => i % 2 ? p : { ...p, ok: false })).counts, false);
  assert.equal(scoreDrill(plan, []).counts, false);
});

test('the practice zones agree with the HUD zones', () => {
  for (const k of ['killfeed', 'ult']) { const z = KIND[k].zone; assert.equal(zoneAt((z.x0 + z.x1) / 2, (z.y0 + z.y1) / 2), k); }
  for (const k of ['left', 'right']) { const z = KIND[k].zone; assert.equal(zoneAt((z.x0 + z.x1) / 2, (z.y0 + z.y1) / 2), null, 'a flank is not on the HUD'); }
  assert.equal(ZONES.length, 6);
});

test('a map packs to small whole numbers and comes back', () => {
  const track = [...hold(.123, .456, 0, 2000), { t: 2010, x: null, y: null, ok: false }, { t: 2600, x: null, y: null, ok: false }, ...hold(1.05, -.04, 3000, 4000)], p = pack(track), back = unpack(p);
  assert.ok(p.v.every(Number.isInteger)); assert.equal(back.length, 40);
  assert.deepEqual(at(back, 500), { t: 500, x: .123, y: .456, ok: true }); assert.equal(at(back, 2400).ok, false); assert.equal(at(back, 3500).x, 1.05);
  assert.deepEqual(pack([]), { hz: 10, v: [] });
});

test('the mouse test eye calibrates through the real maths and stays honest', () => {
  const rnd = random(4), on = (p, dot, from) => Array.from({ length: 12 }, (_, i) => ({ ...p, dot, features: mouseSample(p, from + i * 33, { rnd }).features }));
  const model = fit(DOTS.flatMap((p, i) => on(p, i, 2000 + i))), r = check(model, CHECK.flatMap((p, i) => on(p, i, 3000 + i)));
  assert.ok(r.pass); assert.ok(r.mean > 0 && r.mean < .03, `mean ${r.mean}`); assert.equal(r.points.length, 5);
  assert.equal(mouseSample({ x: .5, y: .5 }, 50).why, 'blink');
});

test('a session file holds no eye picture unless the player asks', () => {
  // Features 15 to 94 are the grey picture of both eyes. mu and scale hold the average one.
  const grey = i => .5 + i / 1000, features = Array.from({ length: 95 }, (_, i) => grey(i)), model = { mu: features, W: [[1, 1]] };
  const rows = [0, 33].map(t => ({ t: 5000 + t, raw: { x: .31, y: .62 }, s: { t, ok: true, features, landmarks: [{ x: 1 }], blink: .1, head: { yaw: 1 }, light: .5, ms: 9, fps: 30 } })), about = { model, checked: null, aspect: 16 / 9, made: 'x' };
  const text = JSON.stringify(session(rows, about)), back = readSession(text);
  assert.ok(!/features|model|landmarks|learn|mu/.test(text)); assert.ok(!text.includes(String(grey(40))), 'no brightness anywhere');
  assert.deepEqual(back.samples[1].raw, { x: .31, y: .62 }, 'the point is kept, so it still replays'); assert.equal(back.samples[1].t, 33);
  const whole = readSession(JSON.stringify(session(rows, { ...about, full: { learn: [{ x: .1, y: .1, features }], checks: [] } })));
  assert.equal(whole.samples[0].features.length, 95); assert.equal(whole.learn.length, 1); assert.ok(whole.model);
  for (const bad of ['no', '{}', '{"format":"voice-stat-eyes-session","version":1,"samples":[]}', JSON.stringify({ ...back, version: 2 })]) assert.throws(() => readSession(bad));
});
test('a saved session replays its own points without a model', async () => {
  const { createEye } = await import('../site/eyes/eye.js'), eye = createEye(), seen = [];
  eye.on(r => seen.push(r)); eye.replay({ samples: [{ t: 0, ok: true, raw: { x: .2, y: .3 } }, { t: 40, ok: false, why: 'blink', raw: null }] });
  await new Promise(done => setTimeout(done, 120)); eye.end();
  assert.deepEqual([seen[0].x, seen[0].y], [.2, .3]); assert.equal(seen[1].x, null);
});

test('the window is placed on its own monitor, whichever one that is', () => {
  const win = { left: 1920, top: 0, outerWidth: 1920, outerHeight: 1080, w: 1920, h: 960 }, second = { width: 1920, height: 1080, availWidth: 1920, availHeight: 1080, availLeft: 1920, availTop: 0 };
  assert.deepEqual(placed(win, second), { sw: 1920, sh: 1080, x: 0, y: 120, w: 1920, h: 960 });
  assert.equal(placed({ ...win, left: -1920 }, { ...second, availLeft: -1920 }).x, 0, 'a monitor on the left');
  assert.equal(placed({ ...win, left: 60, outerWidth: 1860, w: 1860 }, { ...second, availLeft: 60, availWidth: 1860 }).x, 60, 'a taskbar on the left is part of the screen');
  assert.equal(placed({ ...win, left: 100, outerWidth: 800, w: 800 }, {  width: 1920, height: 1080, availWidth: 1920, availHeight: 1080 }).x, 100, 'a browser that says nothing about corners');
});

test('a reader that crashed is thrown away, says so, and is never used again', async () => {
  const made = [], keep = {}; let frames = [];
  const fake = { document: Object.assign(new EventTarget(), { hidden: false }), createImageBitmap: async () => ({ close() {} }), requestAnimationFrame: f => frames.push(f), cancelAnimationFrame() {}, Worker: class { constructor() { made.push(this); setTimeout(() => this.onmessage({ data: { ready: true } })); } postMessage(m) { if (this.crash) return setTimeout(() => this.onerror({ message: 'out of memory' })); setTimeout(() => this.onmessage({ data: { id: m.id, sample: { ok: true, ms: 1 } } })); } terminate() { this.gone = true; } } };
  for (const k in fake) { keep[k] = Object.getOwnPropertyDescriptor(globalThis, k); Object.defineProperty(globalThis, k, { value: fake[k], configurable: true, writable: true }); }
  const error = console.error; console.error = () => {};
  try {
    const { createTracker } = await import('../site/eyes/engine.js'), video = { readyState: 4, videoWidth: 640, videoHeight: 480, currentTime: 0 }, states = []; let samples = 0;
    const turn = async () => { video.currentTime++; const now = frames; frames = []; now.forEach(f => f()); await new Promise(done => setTimeout(done, 8)); };
    const open = () => createTracker({ video, onSample: () => samples++, onState: s => states.push(s) });
    let t = await open(); t.start(); await turn(); assert.equal(samples, 1); t.close();
    t = await open(); assert.equal(made.length, 1, 'a healthy reader is used again'); t.start();
    made[0].crash = true; await turn(); assert.equal(states.at(-1), 'error'); assert.ok(made[0].gone);
    t.start(); assert.equal(states.at(-1), 'error', 'it cannot be woken'); t.close();
    t = await open(); assert.equal(made.length, 2, 'the next start gets a new reader'); t.start(); await turn(); assert.equal(samples, 2); t.close();
  } finally { console.error = error; for (const k in keep) keep[k] ? Object.defineProperty(globalThis, k, keep[k]) : delete globalThis[k]; }
});

test('the page may only talk to itself', async () => {
  const html = await readFile(new URL('../site/eyes/index.html', import.meta.url), 'utf8'), csp = html.match(/Content-Security-Policy" content="([^"]+)"/)[1];
  assert.match(csp, /default-src 'self'/); assert.match(csp, /connect-src 'self';/); assert.ok(!/https?:|\*|'unsafe-(eval|inline)'/.test(csp));
});

test('the spreadsheet has a row per frame and says why a frame was dropped', () => {
  const s = mouseSample({ x: .5, y: .5 }, 1000), rows = csv([{ t: 1000, ok: true, why: null, raw: { x: .5, y: .5 }, x: .5, y: .5, zone: 'middle', s }, { t: 1033, ok: false, why: 'blink', raw: null, x: null, y: null, zone: null, s }]).trim().split('\n');
  assert.equal(rows.length, 3); assert.match(rows[1], /^0,1,,0\.5,0\.5,0\.5,0\.5,middle,/); assert.match(rows[2], /^33,0,blink,,,,,,/);
  assert.equal(new Set(rows.map(r => r.split(',').length)).size, 1);
});

test('every camera problem gets plain words', () => {
  for (const name of ['NotAllowedError', 'NotFoundError', 'NotReadableError', 'Unsupported', 'Whatever']) { const m = cameraError({ name }); assert.ok(m.title.length < 40 && m.text.length < 90); }
  assert.match(cameraError({ name: 'NotAllowedError' }).title, /blocked/);
});
