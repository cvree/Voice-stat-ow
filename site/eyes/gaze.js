// The maths behind the Eyes panel. No browser, no camera, no network: numbers in, numbers out.
// Positions are fractions of the screen (x right, y down). Times are milliseconds.

const median = list => { const s = [...list].sort((a, b) => a - b), n = s.length; return n ? (s[(n - 1) >> 1] + s[n >> 1]) / 2 : NaN; };
const mean = list => list.length ? list.reduce((a, b) => a + b, 0) / list.length : NaN;
const good = s => s && Number.isFinite(s.x) && Number.isFinite(s.y) && Array.isArray(s.features) && s.features.length > 0 && s.features.every(Number.isFinite);

// Solves A w = B for a symmetric positive matrix, several right-hand sides at once.
function solve(A, B) {
  const n = A.length, L = A.map(r => r.slice()), m = B[0].length, W = B.map(r => r.slice());
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
    let s = L[i][j]; for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
    L[i][j] = i === j ? Math.sqrt(Math.max(s, 1e-12)) : s / L[j][j];
  }
  for (let c = 0; c < m; c++) {
    for (let i = 0; i < n; i++) { let s = W[i][c]; for (let k = 0; k < i; k++) s -= L[i][k] * W[k][c]; W[i][c] = s / L[i][i]; }
    for (let i = n - 1; i >= 0; i--) { let s = W[i][c]; for (let k = i + 1; k < n; k++) s -= L[k][i] * W[k][c]; W[i][c] = s / L[i][i]; }
  }
  return W;
}

// Frames of one target share an answer, so a dot counts once however many frames it has.
const keyOf = s => `${s.x.toFixed(3)},${s.y.toFixed(3)}`;
function groupsOf(samples) {
  const groups = new Map();
  for (const s of samples) { const k = keyOf(s); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(s); }
  return [...groups.values()];
}

function ridgeFit(rows, targets, weights, ridge) {
  const d = rows[0].length, total = weights.reduce((a, b) => a + b, 0);
  const mx = Array(d).fill(0), my = [0, 0];
  rows.forEach((r, i) => { for (let j = 0; j < d; j++) mx[j] += weights[i] * r[j] / total; my[0] += weights[i] * targets[i][0] / total; my[1] += weights[i] * targets[i][1] / total; });
  const A = Array.from({ length: d }, () => Array(d).fill(0)), B = Array.from({ length: d }, () => [0, 0]);
  rows.forEach((r, i) => {
    const w = weights[i] / total, c = r.map((v, j) => v - mx[j]);
    for (let a = 0; a < d; a++) { const wa = w * c[a]; for (let b = 0; b <= a; b++) A[a][b] += wa * c[b]; B[a][0] += wa * (targets[i][0] - my[0]); B[a][1] += wa * (targets[i][1] - my[1]); }
  });
  for (let a = 0; a < d; a++) { A[a][a] += ridge; for (let b = 0; b < a; b++) A[b][a] = A[a][b]; }
  const W = solve(A, B);
  return { W, b: [0, 1].map(o => my[o] - mx.reduce((s, v, j) => s + v * W[j][o], 0)) };
}
const apply = (f, r) => [0, 1].map(o => r.reduce((s, v, j) => s + v * f.W[j][o], f.b[o]));

// ---- From a face to numbers ----

// How the engine cuts out an eye: level, in grey, with the corners `span` pixels apart.
export const CROP = { w: 48, h: 28, span: 40 };
const RIGHT = { a: 33, b: 133, iris: [468, 469, 470, 471, 472], up: [33, 246, 161, 160, 159, 158, 157, 173, 133], low: [33, 7, 163, 144, 145, 153, 154, 155, 133] };
const LEFT = { a: 362, b: 263, iris: [473, 474, 475, 476, 477], up: [362, 398, 384, 385, 386, 387, 388, 466, 263], low: [362, 382, 381, 380, 374, 373, 390, 249, 263] };
const RING = Array.from({ length: 48 }, (_, i) => [Math.cos(i * Math.PI / 24), Math.sin(i * Math.PI / 24)]);

function at(I, x, y) {
  const { w, h } = CROP;
  x = x < 0 ? 0 : x > w - 1.001 ? w - 1.001 : x; y = y < 0 ? 0 : y > h - 1.001 ? h - 1.001 : y;
  const i = x | 0, j = y | 0, u = x - i, v = y - j, k = j * w + i;
  return (I[k] * (1 - u) + I[k + 1] * u) * (1 - v) + (I[k + w] * (1 - u) + I[k + w + 1] * u) * v;
}
function line(points, x) {
  if (x <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) if (x <= points[i][0]) { const [x0, y0] = points[i - 1], [x1, y1] = points[i]; return y0 + (y1 - y0) * (x - x0) / (x1 - x0 || 1); }
  return points.at(-1)[1];
}

// The face model places the iris to within a pixel or two. This looks at the picture itself: the best circle is dark
// inside, lighter just outside, judged only on the part of its rim the eyelids leave open.
function findIris(I, [cx, cy], r, up, low) {
  const spots = []; let top = -Infinity;
  for (let gy = -5; gy <= 5; gy++) for (let gx = -7; gx <= 7; gx++) {
    const x = cx + gx, y = cy + gy; let best = -Infinity;
    for (const k of [0.9, 1, 1.1]) {
      const R = r * k; let edge = 0, open = 0, dark = 0;
      for (const [c, s] of RING) {
        dark += at(I, x + c * R * 0.35, y + s * R * 0.35) + at(I, x + c * R * 0.7, y + s * R * 0.7);
        const ox = x + c * (R + 1.3), oy = y + s * (R + 1.3);
        if (ox <= up[0][0] || ox >= up.at(-1)[0] || oy <= line(up, ox) + 0.5 || oy >= line(low, ox) - 0.3) continue;
        open++; edge += Math.max(-60, Math.min(60, at(I, ox, oy) - at(I, x + c * (R - 1.3), y + s * (R - 1.3))));
      }
      const score = (open < 6 ? -50 : edge / open * Math.sqrt(Math.min(open, 24) / 24)) - 0.5 * (dark / RING.length + at(I, x, y)) / 3;
      if (score > best) best = score;
    }
    best -= 0.15 * (gx * gx + gy * gy);
    spots.push([x, y, best]); if (best > top) top = best;
  }
  let sx = 0, sy = 0, sum = 0;
  for (const [x, y, s] of spots) { const w = Math.exp((s - top) / 3); sum += w; sx += w * x; sy += w * y; }
  return [sx / sum, sy / sum];
}

function eyeOf(landmarks, I, eye, W, H) {
  const px = i => [landmarks[i].x * W, landmarks[i].y * H], [ax, ay] = px(eye.a), [bx, by] = px(eye.b);
  const wide = Math.hypot(bx - ax, by - ay) || 1, ux = (bx - ax) / wide, uy = (by - ay) / wide, mx = (ax + bx) / 2, my = (ay + by) / 2;
  const local = i => { const [x, y] = px(i), s = CROP.span / wide; return [((x - mx) * ux + (y - my) * uy) * s + CROP.w / 2, ((y - my) * ux - (x - mx) * uy) * s + CROP.h / 2]; };
  const ring = eye.iris.map(local), first = [mean(ring.map(p => p[0])), mean(ring.map(p => p[1]))];
  const r = (Math.hypot(ring[1][0] - ring[3][0], ring[1][1] - ring[3][1]) + Math.hypot(ring[2][0] - ring[4][0], ring[2][1] - ring[4][1])) / 4;
  const lid = list => list.map(local).sort((p, q) => p[0] - q[0]), up = lid(eye.up), low = lid(eye.low);
  const [ix, iy] = I ? findIris(I, first, r, up, low) : first;
  const u = (ix - CROP.w / 2) / CROP.span, v = (iy - CROP.h / 2) / CROP.span;
  return { u, v, mx, my, dx: (u * ux - v * uy) * wide, dy: (u * uy + v * ux) * wide,
    up: (mean(up.slice(3, 6).map(p => p[1])) - CROP.h / 2) / CROP.span, low: (mean(low.slice(3, 6).map(p => p[1])) - CROP.h / 2) / CROP.span };
}

// The eye as 10 by 4 blocks of brightness, evened out so that room light mostly drops out.
function blocks(I) {
  const out = [];
  for (let j = 0; j < 4; j++) for (let i = 0; i < 10; i++) { let s = 0; for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) s += I[(6 + j * 4 + y) * CROP.w + 4 + i * 4 + x]; out.push(s / 16); }
  const m = mean(out), sd = Math.sqrt(mean(out.map(v => (v - m) ** 2))) || 1;
  return out.map(v => (v - m) / sd);
}

const PUPILS = 6.3, EYEBALL = 1.15; // cm: between the eyes, and from the middle of an eyeball to its iris
export const focal = (W, H) => 0.7 * Math.max(W, H * 16 / 9); // a usual webcam lens, in pixels

// What the regression sees, strongest first. The size of a feature is how far it is trusted:
//   2  where the eye line meets the screen plane, from real geometry, so moving the head moves the answer by the right amount
//   4  the iris inside each eye; 4 the eyelids; 5 the head; 80 the eye pictures
export function featuresOf({ landmarks, matrix, pixels, width: W, height: H }) {
  const R = eyeOf(landmarks, pixels?.[0], RIGHT, W, H), L = eyeOf(landmarks, pixels?.[1], LEFT, W, H);
  const yaw = Math.atan2(matrix[8], matrix[10]), pitch = Math.asin(Math.max(-1, Math.min(1, -matrix[9])));
  const cm = PUPILS * Math.cos(yaw) / (Math.hypot(L.mx - R.mx, L.my - R.my) || 1), Z = focal(W, H) * cm;
  const X = ((R.mx + L.mx) / 2 - W / 2) * cm, Y = ((R.my + L.my) / 2 - H / 2) * cm;
  const held = v => Math.max(-0.65, Math.min(0.65, v)), sx = held((R.dx + L.dx) / 2 * cm / EYEBALL), sy = held((R.dy + L.dy) / 2 * cm / EYEBALL);
  const out = 1 / Math.sqrt(1 - sx * sx - sy * sy);
  return [(X + Z * sx * out) / 15, (Y + Z * sy * out) / 15, R.u * 3.2, R.v * 3.2, L.u * 3.2, L.v * 3.2, R.up * 3, R.low * 3, L.up * 3, L.low * 3,
    X / 50, Y / 50, Z / 100, yaw, pitch, ...(pixels ? [...blocks(pixels[0]), ...blocks(pixels[1])].map(v => v / 15) : Array(80).fill(0))];
}

// ---- Calibration ----

const RIDGES = [0.0001, 0.0003, 0.001, 0.003, 0.01, 0.03, 0.1];

// Ridge regression, fitted a few times: each round trusts the frames that disagree with the rest a little less.
// Features arrive already weighed (see featuresOf), so they are centred but never rescaled one by one.
export function fit(samples, { ridge } = {}) {
  const all = (samples || []).filter(good), size = all[0]?.features.length;
  const use = all.filter(s => s.features.length === size), groups = groupsOf(use);
  if (groups.length < 4) throw new Error('Calibration needs at least 4 different points.');
  const mu = Array.from({ length: size }, (_, j) => mean(use.map(s => s.features[j])));
  const spread = Math.max(...mu.map((m, j) => mean(use.map(s => (s.features[j] - m) ** 2))));
  if (!(spread > 1e-12)) throw new Error('The eyes did not move during calibration.');
  const scale = 1 / Math.sqrt(spread), rowOf = f => f.map((v, j) => (v - mu[j]) * scale);
  const flat = [], base = [];
  for (const g of groups) for (const s of g) { flat.push(s); base.push((s.w > 0 ? s.w : 1) / Math.sqrt(g.length)); }
  const rows = flat.map(s => rowOf(s.features)), targets = flat.map(s => [s.x, s.y]);

  let best = ridge;
  if (!(best > 0)) {
    // Leave whole dots out, or the fit would be marked on frames it has already seen.
    const names = groups.map(g => keyOf(g[0])), folds = Math.min(names.length, 8), fold = flat.map(s => names.indexOf(keyOf(s)) % folds);
    let least = Infinity;
    for (const r of RIDGES) {
      let sum = 0, n = 0;
      for (let k = 0; k < folds; k++) {
        const inn = flat.map((_, i) => i).filter(i => fold[i] !== k), f = ridgeFit(inn.map(i => rows[i]), inn.map(i => targets[i]), inn.map(i => base[i]), r);
        flat.forEach((_, i) => { if (fold[i] === k) { const p = apply(f, rows[i]); sum += base[i] * Math.min(0.3, Math.hypot(p[0] - targets[i][0], (p[1] - targets[i][1]) * 0.5625)); n += base[i]; } });
      }
      if (sum / n < least * 0.995) { least = sum / n; best = r; }
    }
  }
  let weights = base, f;
  for (let round = 0; round < 4; round++) {
    f = ridgeFit(rows, targets, weights, best);
    const off = rows.map((r, i) => { const p = apply(f, r); return Math.hypot(p[0] - targets[i][0], p[1] - targets[i][1]); });
    const cut = Math.max(0.03, 2.5 * median(off));
    weights = base.map((w, i) => off[i] <= cut ? w : w * (cut / off[i]) ** 2);
  }
  return { v: 1, mu, scale, W: f.W, b: f.b, ridge: best, n: use.length, points: groups.length, shift: [0, 0] };
}

export function predict(model, features) {
  if (!model || !Array.isArray(features) || features.length !== model.mu.length) return { x: NaN, y: NaN };
  const p = apply(model, features.map((v, j) => (v - model.mu[j]) * model.scale));
  return { x: p[0] + model.shift[0], y: p[1] + model.shift[1] };
}

// One row per target. The middle of a dot's frames is what counts, so one blink does not fail a check.
export function check(model, samples, { aspect = 16 / 9 } = {}) {
  const points = groupsOf((samples || []).filter(good)).map(g => {
    const p = g.map(s => predict(model, s.features)).filter(q => Number.isFinite(q.x));
    const px = median(p.map(q => q.x)), py = median(p.map(q => q.y)), { x, y } = g[0];
    return { x, y, px, py, error: Math.hypot(px - x, (py - y) / aspect) };
  }).filter(p => Number.isFinite(p.error));
  if (!points.length) return { points, mean: null, median: null, worst: null, bias: { x: 0, y: 0 }, pass: false };
  const e = points.map(p => p.error), m = mean(e), worst = Math.max(...e);
  return { points, mean: m, median: median(e), worst, bias: { x: mean(points.map(p => p.px - p.x)), y: mean(points.map(p => p.py - p.y)) }, pass: points.length >= 3 && m <= PASS.mean && worst <= PASS.worst };
}
// Fractions of the screen width. Tighter than this and the HUD corners cannot be mixed up with the middle.
export const PASS = { mean: 0.08, worst: 0.16 };

// People slump and chairs move: shift the answer to match a few fresh dots without learning anything new.
export function recentre(model, samples) {
  const c = check(model, samples);
  if (!c.points.length) return model;
  const dx = median(c.points.map(p => p.x - p.px)), dy = median(c.points.map(p => p.y - p.py));
  return { ...model, shift: [model.shift[0] + dx, model.shift[1] + dy] };
}

// One Euro filter: steady when the eye rests, quick when it jumps.
export function smoother({ mincutoff = 1.2, beta = 6 } = {}) {
  let last = null;
  const alpha = (cut, dt) => { const r = 2 * Math.PI * cut * dt; return r / (r + 1); };
  const step = (t, x, y) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return last ? { x: last.x, y: last.y } : { x: NaN, y: NaN };
    const dt = last ? (t - last.t) / 1000 : 0;
    if (!last || dt > 0.5 || dt < 0) { last = { t, x, y, vx: 0, vy: 0 }; return { x, y }; }
    if (dt === 0) return { x: last.x, y: last.y };
    const a = alpha(1, dt), vx = last.vx + a * ((x - last.x) / dt - last.vx), vy = last.vy + a * ((y - last.y) / dt - last.vy);
    const k = alpha(mincutoff + beta * Math.hypot(vx, vy), dt);
    last = { t, x: last.x + k * (x - last.x), y: last.y + k * (y - last.y), vx, vy };
    return { x: last.x, y: last.y };
  };
  step.reset = () => { last = null; };
  return step;
}

// Where the Overwatch HUD sits on a 16:9 screen, a little larger than drawn because a webcam is not exact.
export const ZONES = [
  { id: 'middle', label: 'Middle', x0: 0.30, y0: 0.22, x1: 0.70, y1: 0.76 },
  { id: 'killfeed', label: 'Kill feed', x0: 0.74, y0: 0, x1: 1, y1: 0.30 },
  { id: 'objective', label: 'Objective', x0: 0.34, y0: 0, x1: 0.66, y1: 0.18 },
  { id: 'ult', label: 'Ult', x0: 0.40, y0: 0.80, x1: 0.60, y1: 1 },
  { id: 'health', label: 'Health', x0: 0, y0: 0.76, x1: 0.32, y1: 1 },
  { id: 'abilities', label: 'Abilities', x0: 0.68, y0: 0.76, x1: 1, y1: 1 },
];

export function zoneAt(x, y, zones = ZONES, margin = 0) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  let id = null, least = Infinity;
  for (const z of zones) {
    const off = Math.hypot(Math.max(z.x0 - x, 0, x - z.x1), Math.max(z.y0 - y, 0, y - z.y1));
    if (off <= margin && off < least) { least = off; id = z.id; }
  }
  return id;
}

const MARGIN = 0.05, DWELL = 100, GAP = 250; // a blink inside one look does not split it
const readable = (track) => (track || []).filter(p => p && Number.isFinite(p.t)).sort((a, b) => a.t - b.t);

export function looks(track, zones = ZONES) {
  const out = [], t = readable(track);
  let open = null;
  const shut = () => { if (open?.zone && open.end - open.start >= DWELL) out.push(open); open = null; };
  for (const p of t) {
    if (!p.ok || !Number.isFinite(p.x) || !Number.isFinite(p.y)) { if (open && p.t - open.end > GAP) shut(); continue; }
    const zone = zoneAt(p.x, p.y, zones, MARGIN);
    if (open && p.t - open.end > GAP) shut();
    // A look lasts until the eyes are seen somewhere else.
    if (open && open.zone === zone) open.end = p.t; else { if (open) open.end = p.t; shut(); open = { zone, start: p.t, end: p.t }; }
  }
  shut();
  return out;
}

// hudChecks: a fight is a chance when at least half of it could be read, a hit when the eyes went to the HUD in it.
// Without fights the recording is cut into 20 second stretches.
export function measures(track, { fights, deaths } = {}, zones = ZONES) {
  const t = readable(track), seen = looks(t, zones), hud = seen.filter(l => l.zone !== 'middle');
  const share = Object.fromEntries(zones.map(z => [z.id, 0]));
  let known = 0, runs = [], away = null;
  for (let i = 0; i < t.length - 1; i++) {
    const p = t[i], ms = Math.min(t[i + 1].t - p.t, GAP);
    if (!p.ok || !Number.isFinite(p.x) || !Number.isFinite(p.y)) { if (away && p.t - away.end > GAP) away = null; continue; }
    const zone = zoneAt(p.x, p.y, zones, MARGIN);
    known += ms; if (zone) share[zone] += ms;
    if (zone === 'middle' || (away && p.t - away.end > GAP)) away = null;
    if (zone !== 'middle') { if (!away) runs.push(away = { start: p.t, end: p.t }); away.end = p.t + ms; }
  }
  for (const id in share) share[id] = known ? share[id] / known : 0;
  let spans = fights;
  if (!spans) { spans = []; if (t.length) for (let a = t[0].t; a + 20000 <= t.at(-1).t; a += 20000) spans.push({ start: a, end: a + 20000 }); }
  const count = { n: 0, hit: 0 };
  for (const f of spans) {
    if (!(f.end > f.start)) continue;
    let read = 0;
    for (let i = 0; i < t.length - 1; i++) if (t[i].ok && t[i].t >= f.start && t[i].t < f.end) read += Math.min(t[i + 1].t - t[i].t, GAP);
    if (read < (f.end - f.start) / 2) continue;
    count.n++; if (hud.some(l => l.start < f.end && l.end > f.start)) count.hit++;
  }
  // The zone the eyes were on most in the last second alive. null: they could not be read, or were between zones.
  const beforeDeath = (deaths || []).map(d => {
    const sum = {};
    for (const p of t) if (p.ok && p.t >= d - 1000 && p.t <= d) { const z = zoneAt(p.x, p.y, zones, MARGIN); if (z) sum[z] = (sum[z] || 0) + 1; }
    return Object.entries(sum).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  });
  return { hudChecks: count, share, away: { longestMs: runs.reduce((m, r) => Math.max(m, r.end - r.start), 0) }, beforeDeath };
}
