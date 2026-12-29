// The parts of the Eyes page that need no page: where the dots go, how far off is too far, the practice fight and its count.
// Positions are fractions of the screen, 0..1. Times are milliseconds.

/* ---------- Dots ---------- */
const lo = .06, hi = .94, a = .28, b = .72;
// Centre first because it is the easiest, then long jumps so nobody learns the order.
export const DOTS = [[.5, .5], [lo, lo + .02], [hi, hi - .02], [lo, hi - .02], [hi, lo + .02], [.5, lo + .02], [.5, hi - .02], [lo, .5], [hi, .5], [a, a], [b, b], [b, a], [a, b]].map(([x, y]) => ({ x, y }));
export const NINE = DOTS.slice(0, 9);
// None of these sit on a calibration dot, so the check is not marking its own homework.
export const CHECK = [[.38, .4], [.85, .17], [.16, .84], [.6, .88], [.8, .6]].map(([x, y]) => ({ x, y }));
export const QUICK = [[.5, .5], [.12, .14], [.88, .86], [.12, .86], [.88, .14]].map(([x, y]) => ({ x, y }));

/** The gliding target: one smooth loop that crosses the whole screen. u runs 0..1. */
export const glide = u => ({ x: .5 + .42 * Math.sin(2 * Math.PI * u), y: .5 + .4 * Math.sin(4 * Math.PI * u + .9 * Math.sin(2 * Math.PI * u)) });

/* ---------- Screen size ---------- */
export const CARD_CM = 8.56;
export const cardToWidth = (cardPx, screenPx) => CARD_CM * screenPx / cardPx;
export const inchesToWidth = (inches, w = 16, h = 9) => inches * 2.54 * w / Math.hypot(w, h);
export const SIZES = [14, 16, 24, 27, 32];
export function offBy(fraction, cmWidth) {
  const cm = fraction * cmWidth;
  if (!Number.isFinite(fraction) || !Number.isFinite(cm)) return 'Not measured';
  return cm < 1 ? 'Off by less than 1 cm' : `Off by about ${Math.round(cm)} cm`;
}

/* ---------- Screen to page. The tracker thinks in screens; outside fullscreen the page is only part of one. ---------- */
export const toView = (p, e) => ({ x: (p.x * e.sw - e.x) / e.w, y: (p.y * e.sh - e.y) / e.h });
/** Browsers count a window's place across all monitors. This one's own corner is where its free area starts, or a taskbar further in. */
export function placed({ left, top, outerWidth, outerHeight, w, h }, s) {
  const corner = (free, spare) => free > 0 && free <= spare ? 0 : free || 0;
  const x = Math.max(0, left - corner(s.availLeft, s.width - s.availWidth) + Math.max(0, outerWidth - w) / 2), y = Math.max(0, top - corner(s.availTop, s.height - s.availHeight) + Math.max(0, outerHeight - h));
  return { sw: Math.max(s.width, x + w), sh: Math.max(s.height, y + h), x, y, w, h };
}
export const toScreen = (p, e) => ({ x: (p.x * e.w + e.x) / e.sw, y: (p.y * e.h + e.y) / e.sh });

/* ---------- Practice fight ---------- */
export const KIND = {
  killfeed: { title: 'Kill feed', zone: { x0: .74, y0: 0, x1: 1, y1: .3 } },
  ult: { title: 'Ult ready', zone: { x0: .4, y0: .8, x1: .6, y1: 1 } },
  left: { title: 'Flank', zone: { x0: 0, y0: .32, x1: .2, y1: .72 } },
  right: { title: 'Flank', zone: { x0: .8, y0: .34, x1: 1, y1: .72 } }
};
export const WITHIN = 2000;
export const random = seed => () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

/** Nine things worth a look: four kills, three ults, a flank from each side. Never the same thing three times in a row. */
export function drillPlan(seed = 1) {
  const rnd = random(seed), kinds = ['killfeed', 'killfeed', 'killfeed', 'killfeed', 'ult', 'ult', 'ult', 'left', 'right'];
  let order;
  do {
    order = [...kinds];
    for (let i = order.length - 1; i; i--) { const j = Math.floor(rnd() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  } while (order.some((k, i) => i > 1 && k === order[i - 1] && k === order[i - 2]));
  let at = 2600;
  const events = order.map((kind, id) => { const e = { id, kind, at: Math.round(at) }; at += 3400 + rnd() * 1500; return e; });
  return { events, length: Math.round(events.at(-1).at + WITHIN + 900) };
}

const inside = (p, z, m) => p.x >= z.x0 - m && p.x <= z.x1 + m && p.y >= z.y0 - m && p.y <= z.y1 + m;
/**
 * When did the eyes get there? track is [{t, x, y, ok}]. Null: they did not. ms is null when they were already there,
 * because then there was nothing to react to.
 */
export function lookedAt(event, track, { within = WITHIN, dwell = 100, gap = 250, margin = .02 } = {}) {
  const zone = event.zone || KIND[event.kind].zone;
  let start = null, last = null;
  for (const p of track) {
    if (p.t < event.at - 400) continue;
    const dead = p.ok === false;
    // A blink on the way does not end a look. A longer gap does.
    if (start !== null && p.t - last > gap) start = null;
    if (dead) continue;
    if (inside(p, zone, margin)) {
      if (start === null) { if (p.t > event.at + within) return null; start = p.t; }
      last = p.t;
      if (p.t >= event.at && p.t - start >= dwell) return { ms: start < event.at + 80 ? null : Math.round(start - event.at) };
    } else start = null;
  }
  return null;
}
export function scoreDrill(plan, track, options) {
  const during = track.filter(p => p.t >= 0 && p.t <= plan.length), seen = during.length ? during.filter(p => p.ok !== false).length / during.length : 0;
  const events = plan.events.map(e => { const look = lookedAt(e, track, options); return { ...e, hit: !!look, ms: look?.ms ?? null }; });
  const times = events.filter(e => e.ms !== null).map(e => e.ms).sort((p, q) => p - q);
  const kinds = {};
  for (const e of events) { const k = kinds[KIND[e.kind].title] ||= { n: 0, hit: 0 }; k.n++; if (e.hit) k.hit++; }
  // With the face out of view for a third of the fight, a miss could be the camera's. Then nothing counts.
  return { n: events.length, hit: events.filter(e => e.hit).length, ms: times.length ? times[times.length >> 1] : null, kinds, events, seen, counts: seen >= .66 };
}
export const seconds = ms => `${(ms / 1000).toFixed(1)} s`;

/* ---------- Files ---------- */
const HZ = 10, NONE = -1;
/** A whole map as whole numbers, ten points a second. Minus one means the eyes were lost. */
export function pack(track) {
  const v = [];
  if (!track.length) return { hz: HZ, v };
  const end = track.at(-1).t;
  let i = 0;
  for (let t = 0; t <= end; t += 1000 / HZ) {
    while (i < track.length - 1 && track[i + 1].t <= t) i++;
    const p = track[i], near = p && Math.abs(p.t - t) < 300 && p.ok !== false && Number.isFinite(p.x);
    v.push(near ? Math.round(Math.min(1.2, Math.max(-.2, p.x)) * 1000) + 200 : NONE, near ? Math.round(Math.min(1.2, Math.max(-.2, p.y)) * 1000) + 200 : NONE);
  }
  return { hz: HZ, v };
}
export function unpack({ hz, v }) {
  const out = [];
  for (let i = 0; i < v.length; i += 2) { const ok = v[i] !== NONE; out.push({ t: i / 2 * 1000 / hz, x: ok ? (v[i] - 200) / 1000 : null, y: ok ? (v[i + 1] - 200) / 1000 : null, ok }); }
  return out;
}
export const at = (track, t) => { let l = 0, r = track.length - 1; if (r < 0) return null; while (l < r) { const m = (l + r + 1) >> 1; if (track[m].t <= t) l = m; else r = m - 1; } return track[l]; };

const COLUMNS = ['ms', 'ok', 'why', 'raw_x', 'raw_y', 'x', 'y', 'zone', 'blink', 'yaw', 'pitch', 'roll', 'distance', 'light', 'work_ms', 'fps'];
export function csv(rows) {
  const cell = v => v === null || v === undefined || Number.isNaN(v) ? '' : typeof v === 'number' ? String(Math.round(v * 1e4) / 1e4) : /[",\n]/.test(v) ? `"${String(v).replaceAll('"', '""')}"` : String(v);
  const start = rows[0]?.t ?? 0;
  return `${[COLUMNS, ...rows.map(r => [r.t - start, r.ok ? 1 : 0, r.why || '', r.raw?.x, r.raw?.y, r.x, r.y, r.zone, r.s?.blink, r.s?.head?.yaw, r.s?.head?.pitch, r.s?.head?.roll, r.s?.head?.distance, r.s?.light, r.s?.ms, r.s?.fps])].map(r => r.map(cell).join(',')).join('\n')}\n`;
}
export const SESSION = 'voice-stat-eyes-session';
/**
 * A session: where the eyes were, frame by frame, and no picture. The features hold a 10 by 4 grey picture of each eye, and
 * the model holds the average one, so both stay out unless the player asks for the full file (full: {learn, checks}).
 */
export function session(rows, { model, checked, aspect, made, full = null }) {
  const start = rows[0]?.t ?? 0, r4 = v => typeof v === 'number' ? Math.round(v * 1e5) / 1e5 : v;
  return { format: SESSION, version: 1, made, aspect, check: checked || null, ...(full ? { model, learn: full.learn || [], checks: full.checks || [] } : {}),
    samples: rows.map(({ t, s, raw }) => ({ t: Math.round(t - start), ok: s.ok, why: s.why || null, raw: raw ? { x: r4(raw.x), y: r4(raw.y) } : null, ...(full ? { features: s.features?.map(r4) || null } : {}), blink: r4(s.blink), head: s.head && Object.fromEntries(Object.entries(s.head).map(([k, v]) => [k, r4(v)])), eyes: s.eyes && { left: { x: r4(s.eyes.left.x), y: r4(s.eyes.left.y) }, right: { x: r4(s.eyes.right.x), y: r4(s.eyes.right.y) } }, light: r4(s.light), ms: r4(s.ms), fps: r4(s.fps) })) };
}
export function readSession(text) {
  let s; try { s = JSON.parse(text); } catch { throw new Error('That file is not a session.'); }
  if (s?.format !== SESSION || !Array.isArray(s.samples) || !s.samples.length || !s.samples.every(x => Number.isFinite(x?.t))) throw new Error('That file is not a session.');
  if (s.version !== 1) throw new Error('That session is from a newer version.');
  return s;
}

/* ---------- The test eye: a mouse that behaves like a webcam eye, shaky and a little off ---------- */
export function mouseSample(p, t, { rnd = Math.random, shake = .012, fps = 30 } = {}) {
  const n = () => (rnd() + rnd() + rnd() - 1.5) * shake, x = p.x - .5, y = p.y - .5, yaw = 3 * Math.sin(t / 2100) + x * 8, pitch = 2 * Math.sin(t / 2900) + y * 5;
  const blink = t % 4700 < 130 ? 1 : .06;
  return { t, ok: blink < .5, why: blink < .5 ? null : 'blink', blink, head: { yaw, pitch, roll: Math.sin(t / 3700), distance: 62 }, light: .62, ms: .2, fps, landmarks: null,
    features: [x * .9 + n(), y * .8 + n(), x * .85 + y * .04 + n(), y * .82 - x * .03 + n()], eyes: { left: { x: .43 - x * .012, y: .42 + y * .008 }, right: { x: .57 - x * .012, y: .42 + y * .008 } } };
}

/* ---------- Plain words ---------- */
export const WHY = { 'no-face': 'I can\'t see your face', 'two-faces': 'Two faces. One player, please', blink: 'Blink', 'too-dark': 'Too dark. Turn a light on', 'turned-away': 'Face the screen', 'too-far': 'Move closer' };
export function cameraError(error) {
  const n = error?.name;
  if (n === 'NotAllowedError' || n === 'SecurityError') return { title: 'The camera is blocked', text: 'Press the camera icon next to the web address, allow it, then try again.' };
  if (n === 'NotFoundError' || n === 'OverconstrainedError') return { title: 'No webcam found', text: 'Plug one in and try again.' };
  if (n === 'NotReadableError' || n === 'AbortError') return { title: 'The camera is busy', text: 'Another app is using it. Close that app and try again.' };
  if (n === 'Unsupported') return { title: 'This browser can\'t do it', text: 'Try Chrome or Edge on a computer.' };
  return { title: 'The eye tracker did not start', text: 'Reload the page and try again.' };
}
