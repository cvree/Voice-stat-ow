import test from 'node:test';
import assert from 'node:assert/strict';
import { fit, predict, check, recentre, smoother, ZONES, zoneAt, looks, measures, featuresOf, CROP, PASS } from '../site/eyes/gaze.js';

// Made-up eyes: a drawn iris in a drawn eye, placed by real geometry, then read back through the site's own code.
let seed = 5; const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647, noise = s => (rand() + rand() + rand() - 1.5) * s;
const W = 1280, H = 720, SCREEN = [53, 30], FAR = 60, F = 0.7 * W;
function face(x, y, { move = [0, 0, 0], jitter = 0.3, picture = true } = {}) {
  const eye = [move[0], 12 + move[1], FAR + move[2]], look = [(x - 0.5) * SCREEN[0], y * SCREEN[1] + 1, 0];
  const v = [look[0] - eye[0], look[1] - eye[1], -eye[2]], n = Math.hypot(...v), k = F / eye[2];
  const dx = 1.15 * v[0] / n, dy = 1.15 * v[1] / n;
  const landmarks = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 })), pixels = [];
  const put = (i, px, py) => { landmarks[i] = { x: px / W, y: py / H, z: 0 }; };
  for (const [side, a, b, iris, up, low] of [[-1, 33, 133, 468, [246, 161, 160, 159, 158, 157, 173], [7, 163, 144, 145, 153, 154, 155]], [1, 362, 263, 473, [398, 384, 385, 386, 387, 388, 466], [382, 381, 380, 374, 373, 390, 249]]]) {
    const cx = W / 2 + (eye[0] + side * 3.15) * k, cy = H / 2 + (eye[1] - 12) * k, half = 1.5 * k, s = CROP.span / (2 * half), r = 0.585 * k;
    put(a, cx - half, cy); put(b, cx + half, cy);
    up.forEach((i, j) => { const t = (j + 1) / 8 * 2 - 1; put(i, cx + t * half, cy - 0.75 * k * (1 - t * t)); }); low.forEach((i, j) => { const t = (j + 1) / 8 * 2 - 1; put(i, cx + t * half, cy + 0.6 * k * (1 - t * t)); });
    // The face model's iris is a little off, as the real one is; the picture is not.
    const ix = cx + dx * k, iy = cy + dy * k, ex = noise(jitter * 6), ey = noise(jitter * 6);
    put(iris, ix + ex, iy + ey); put(iris + 1, ix + r + ex, iy + ey); put(iris + 2, ix + ex, iy - r + ey); put(iris + 3, ix - r + ex, iy + ey); put(iris + 4, ix + ex, iy + r + ey);
    const pic = [];
    for (let j = 0; j < CROP.h; j++) for (let i = 0; i < CROP.w; i++) {
      const px = (i - CROP.w / 2) / s, py = (j - CROP.h / 2) / s, t = px / half, inside = Math.abs(t) < 1 && py > -0.75 * k * (1 - t * t) && py < 0.6 * k * (1 - t * t);
      const edge = (Math.hypot(px - dx * k, py - dy * k) - r) * s; pic.push((inside ? 60 + 130 * Math.max(0, Math.min(1, edge + 0.5)) : 150) + noise(6));
    }
    pixels.push(pic);
  }
  return featuresOf({ landmarks, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -FAR, 1], pixels: picture ? pixels : null, width: W, height: H });
}
const DOTS = [[0.5, 0.5]]; for (const y of [0.08, 0.5, 0.92]) for (const x of [0.05, 0.35, 0.65, 0.95]) DOTS.push([x, y]);
const shoot = (dots, frames, how) => dots.flatMap(([x, y]) => Array.from({ length: frames }, () => ({ x, y, features: face(x, y, how) })));
const TEST = [[0.2, 0.3], [0.8, 0.25], [0.5, 0.75], [0.15, 0.85], [0.9, 0.9], [0.6, 0.4]];
const calibration = shoot(DOTS, 6), model = fit(calibration), fresh = shoot(TEST, 5);

test('a calibration finds points it has not seen, and says so', () => {
  const c = check(model, fresh);
  assert.equal(c.points.length, 6); assert.ok(c.mean < 0.03, `mean ${c.mean}`); assert.ok(c.worst >= c.mean && c.worst >= c.median); assert.equal(c.pass, true);
  assert.deepEqual(JSON.parse(JSON.stringify(model)), model, 'the model is plain data');
});
test('looking for the iris in the picture beats the face model alone', () => {
  const how = { picture: false }, plain = check(fit(shoot(DOTS, 6, how)), shoot(TEST, 5, how)), seen = check(model, fresh);
  assert.ok(seen.mean < plain.mean * 0.7, `${seen.mean} against ${plain.mean}`);
});
test('moving the head moves the answer the right way', () => {
  for (const move of [[3, 0, 0], [-3, 0, 0], [0, 2, 0], [0, 0, 6]]) { const c = check(model, shoot(TEST, 5, { move })); assert.ok(c.mean < 0.05, `${move}: ${c.mean}`); }
  // Without the geometry the same lean is read as a glance.
  const cut = list => list.map(s => ({ ...s, features: s.features.slice(2, 10) }));
  assert.ok(check(fit(cut(calibration)), cut(shoot(TEST, 5, { move: [4, 0, 0] }))).mean > check(model, shoot(TEST, 5, { move: [4, 0, 0] })).mean * 1.5);
});
test('blinks and glances away do not spoil a calibration', () => {
  const bad = calibration.map((s, i) => i % 6 === 0 ? { ...s, features: face(rand(), rand()) } : s);
  assert.ok(check(fit(bad), fresh).mean < 0.04);
});
test('recentre takes out a shift and changes nothing else', () => {
  const off = { ...model, shift: [0.09, -0.07] }, back = recentre(off, shoot([[0.5, 0.5], [0.2, 0.2], [0.8, 0.8]], 5));
  assert.ok(check(off, fresh).bias.x > 0.07); assert.ok(check(back, fresh).mean < 0.03); assert.deepEqual(off.shift, [0.09, -0.07]); assert.equal(back.W, off.W);
  assert.equal(recentre(model, []), model);
});
test('bad input: too few dots, still eyes, broken frames', () => {
  assert.throws(() => fit([]), /at least 4/); assert.throws(() => fit(undefined), /at least 4/); assert.throws(() => fit(shoot(DOTS.slice(0, 3), 4)), /at least 4/);
  assert.throws(() => fit(DOTS.map(([x, y]) => ({ x, y, features: [1, 2, 3] }))), /did not move/);
  const broken = [...calibration, { x: 0.5, y: 0.5, features: [] }, { x: NaN, y: 0, features: calibration[0].features }, { x: 0.1, y: 0.1, features: calibration[0].features.map(() => NaN) }, null];
  assert.deepEqual(predict(fit(broken), fresh[0].features), predict(model, fresh[0].features));
  assert.ok(Number.isNaN(predict(model, [1, 2]).x)); assert.ok(Number.isNaN(predict(null, [1]).x));
  const none = check(model, []); assert.equal(none.pass, false); assert.equal(none.mean, null);
});
test('check counts error in screen widths and fails a poor fit', () => {
  const flat = { v: 1, mu: [0], scale: 1, W: [[0, 0]], b: [0.5, 0.5], shift: [0, 0] }, at = (x, y) => ({ x, y, features: [1] });
  const c = check(flat, [at(0.5, 1), at(0.6, 0.5), at(0.5, 0.5)]); assert.ok(Math.abs(c.points[0].error - 0.28125) < 1e-9); assert.ok(Math.abs(c.points[1].error - 0.1) < 1e-9); assert.equal(c.pass, false);
  assert.ok(Math.abs(check(flat, [at(0.5, 1)], { aspect: 1 }).mean - 0.5) < 1e-9); assert.ok(PASS.mean < PASS.worst);
});
test('the smoother steadies a still eye, follows a jump, and starts over', () => {
  const s = smoother(); let far = 0, raw = 0, p;
  for (let i = 0; i < 90; i++) { const x = 0.5 + noise(0.04); p = s(i * 33, x, 0.5); if (i > 10) { far += Math.abs(p.x - 0.5); raw += Math.abs(x - 0.5); } }
  assert.ok(far < raw * 0.6, `${far / raw}`);
  for (let i = 90; i < 98; i++) p = s(i * 33, 0.9, 0.5); assert.ok(p.x > 0.85, `caught up to ${p.x}`);
  assert.deepEqual(s(98 * 33, NaN, 0.5), p); s.reset(); assert.deepEqual(s(99 * 33, 0.1, 0.2), { x: 0.1, y: 0.2 });
});
test('zones sit where the HUD is', () => {
  for (const [x, y, id] of [[0.5, 0.5, 'middle'], [0.92, 0.1, 'killfeed'], [0.5, 0.05, 'objective'], [0.5, 0.92, 'ult'], [0.1, 0.9, 'health'], [0.9, 0.9, 'abilities'], [0.05, 0.4, null], [NaN, 0.5, null]]) assert.equal(zoneAt(x, y), id);
  assert.equal(zoneAt(1.04, 0.1), null); assert.equal(zoneAt(1.04, 0.1, ZONES, 0.05), 'killfeed');
  for (const z of ZONES) assert.ok(z.label && z.x0 < z.x1 && z.y0 < z.y1);
});
const PLACE = { middle: [0.5, 0.5], killfeed: [0.9, 0.1], health: [0.1, 0.9], none: [0.05, 0.45] };
const track = (...parts) => { const out = []; let t = 0; for (const [where, ms] of parts) for (const end = t + ms; t < end; t += 50) out.push(where === 'blink' ? { t, x: NaN, y: NaN, ok: false } : { t, x: PLACE[where][0], y: PLACE[where][1], ok: true }); return out; };
test('looks: glances count, flickers do not, a blink does not split one', () => {
  assert.deepEqual(looks(track(['middle', 1000], ['killfeed', 300], ['middle', 50], ['health', 200], ['blink', 150], ['health', 200])).map(l => [l.zone, l.start, l.end]), [['middle', 0, 1000], ['killfeed', 1000, 1300], ['health', 1350, 1850]]);
  assert.deepEqual(looks([]), []); assert.deepEqual(looks(undefined), []);
  assert.equal(looks(track(['middle', 500], ['blink', 1000], ['middle', 500])).length, 2);
});
test('measures: chances and hits per fight, share, time away, the second before a death', () => {
  const t = track(['middle', 4000], ['killfeed', 400], ['middle', 5600], ['blink', 8000], ['middle', 2000], ['none', 1500], ['health', 1000], ['middle', 500]);
  const m = measures(t, { fights: [{ start: 0, end: 5000 }, { start: 5000, end: 10000 }, { start: 10000, end: 18000 }], deaths: [22400, 14000, 9000] });
  assert.deepEqual(m.hudChecks, { n: 2, hit: 1 }, 'a fight nobody could read is not a miss'); assert.equal(m.away.longestMs, 2500); assert.deepEqual(m.beforeDeath, ['health', null, 'middle']);
  const sum = Object.values(m.share).reduce((a, b) => a + b, 0); assert.ok(sum > 0.85 && sum < 1 && m.share.middle > 0.7);
  assert.deepEqual(measures([]), { hudChecks: { n: 0, hit: 0 }, share: Object.fromEntries(ZONES.map(z => [z.id, 0])), away: { longestMs: 0 }, beforeDeath: [] });
});
