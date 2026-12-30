// Dev tools for the eye tracker: what the camera sees, what the tracker makes of it, and how far off each dot is.
import { ZONES } from './gaze.js';
import { el, plate, save } from './dom.js';
import { WHY, csv, readSession, session } from './kit.js';

const OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
const LIDS = [[33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246], [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466]];
const TONE = { blink: '#ffd34d', 'no-face': '#ff4059', 'two-faces': '#ff4059', 'too-dark': '#b07bff', 'turned-away': '#ff8b5e', 'too-far': '#ff8b5e' };
const SPAN = 10000;
const mid = list => { const s = list.filter(Number.isFinite).sort((a, b) => a - b); return s.length ? s[s.length >> 1] : null; };

/** The camera picture, mirrored, with the face mesh, both irises and a ray out of each eye. Without a camera it draws a mask. */
export function drawFace(canvas, eye, row, show = { mesh: true, iris: true, rays: true }) {
  const g = canvas.getContext('2d'), w = canvas.width, h = canvas.height, v = eye.video, s = row?.s;
  g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#0a1a38'; g.fillRect(0, 0, w, h);
  g.setTransform(-1, 0, 0, 1, w, 0);
  // The picture may not be 16:9: cover, then draw points with the same crop.
  const vw = v?.videoWidth || 16, vh = v?.videoHeight || 9, k = Math.max(w / vw, h / vh), ox = (w - vw * k) / 2, oy = (h - vh * k) / 2, X = x => ox + x * vw * k, Y = y => oy + y * vh * k;
  if (v?.videoWidth) { g.drawImage(v, ox, oy, vw * k, vh * k); }
  if (!s?.eyes) return;
  const L = s.landmarks, path = (list, close = true) => { g.beginPath(); list.forEach((n, i) => { const p = L[n]; if (p) i ? g.lineTo(X(p.x), Y(p.y)) : g.moveTo(X(p.x), Y(p.y)); }); if (close) g.closePath(); g.stroke(); };
  g.lineWidth = Math.max(1, w / 480);
  if (L && show.mesh) {
    g.fillStyle = 'rgba(90,190,255,.75)'; const r = Math.max(.8, w / 640); for (let i = 0; i < Math.min(468, L.length); i++) g.fillRect(X(L[i].x) - r, Y(L[i].y) - r, 2 * r, 2 * r);
    g.strokeStyle = 'rgba(90,190,255,.8)'; path(OVAL); g.strokeStyle = '#fff'; LIDS.forEach(l => path(l));
  }
  const E = [s.eyes.left, s.eyes.right], gap = Math.hypot((E[0].x - E[1].x) * vw, (E[0].y - E[1].y) * vh) * k;
  const cx = X((E[0].x + E[1].x) / 2), cy = Y((E[0].y + E[1].y) / 2);
  if (!L && show.mesh) {
    const turn = (s.head?.yaw || 0) / 60, nod = (s.head?.pitch || 0) / 60;
    g.save(); g.translate(cx, cy + gap * .35); g.rotate((s.head?.roll || 0) * Math.PI / 180); g.strokeStyle = 'rgba(90,190,255,.55)';
    for (let i = -3; i <= 3; i++) { g.beginPath(); g.ellipse(0, 0, Math.abs(Math.sin(i / 3 * 1.5 - turn)) * gap * 1.12, gap * 1.5, 0, i < 0 ? Math.PI / 2 : -Math.PI / 2, i < 0 ? Math.PI * 1.5 : Math.PI / 2); g.stroke(); }
    for (let i = -3; i <= 3; i++) { const y = i / 3.4 * gap * 1.5, r = Math.sqrt(Math.max(0, 1 - (i / 3.4) ** 2)) * gap * 1.12; g.beginPath(); g.ellipse(0, y, r, Math.abs(gap * .2 * (i / 3 + nod)) + .5, 0, i > 0 ? 0 : Math.PI, i > 0 ? Math.PI : Math.PI * 2); g.stroke(); }
    g.restore();
    g.strokeStyle = '#fff'; g.fillStyle = 'rgba(8,17,34,.85)';
    for (const [i, m] of [[0, -.5], [1, .5]]) { g.beginPath(); g.ellipse(cx + (E[i].x > E[1 - i].x ? .5 : -.5) * gap, cy, gap * .25, gap * .13 * (1 - Math.min(.92, s.blink)), 0, 0, 7); g.fill(); g.stroke(); }
  }
  E.forEach((p, i) => {
    const x = X(p.x), y = Y(p.y), r = gap * .09;
    if (show.rays && row.raw) {
      // The camera sits above the screen, so looking right in the picture is looking left on the screen.
      const dx = -(row.x - .5) * gap * 3.4, dy = (row.y + .06) * gap * 1.7, ray = g.createLinearGradient(x, y, x + dx, y + dy); ray.addColorStop(0, 'rgba(250,156,30,.95)'); ray.addColorStop(1, 'rgba(250,156,30,0)');
      g.strokeStyle = ray; g.lineWidth = Math.max(2, w / 130); g.beginPath(); g.moveTo(x, y); g.lineTo(x + dx, y + dy); g.stroke();
    }
    if (show.iris) { g.lineWidth = Math.max(1.5, w / 260); g.strokeStyle = '#fa9c1e'; g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke(); g.fillStyle = '#fff'; g.beginPath(); g.arc(x, y, Math.max(1.5, r * .22), 0, 7); g.fill(); }
  });
}

/** Targets and where the eyes landed, joined by a line. result comes from check(). */
export function arrows(g, w, h, points, color, big = 1) {
  g.lineCap = 'round';
  for (const p of points || []) {
    const x = p.x * w, y = p.y * h, px = p.px * w, py = p.py * h;
    g.strokeStyle = 'rgba(255,255,255,.95)'; g.lineWidth = 2 * big; g.beginPath(); g.arc(x, y, 5.5 * big, 0, 7); g.stroke();
    g.strokeStyle = color; g.lineWidth = 2.6 * big; g.beginPath(); g.moveTo(x, y); g.lineTo(px, py); g.stroke();
    g.fillStyle = color; g.beginPath(); g.arc(px, py, 4 * big, 0, 7); g.fill();
  }
}

export function createDev(host, app) {
  const { eye } = app, show = { mesh: true, iris: true, rays: true, dots: true };
  let open = false, off = null, dirty = false, last = null, raf = 0, painted = 0, taped = null, tested = null;
  const picture = el('canvas'), strip = el('canvas'), pad = el('canvas'); picture.width = 640; picture.height = 360; strip.width = 640; strip.height = 96; pad.width = 640; pad.height = 360;
  for (const [c, name] of [[picture, 'Camera picture with the face mesh'], [strip, 'The last ten seconds of frames'], [pad, 'Raw point and smoothed point']]) { c.setAttribute('role', 'img'); c.setAttribute('aria-label', name); }
  const fact = (name, unit = '') => { const b = el('b', '', '–'); const box = el('div', 'fact', el('span', '', name), el('p', '', b, unit && el('small', '', unit))); return { box, set: v => { b.textContent = v ?? '–'; }, mark: m => { box.dataset.mark = m || ''; } }; };
  const F = { fps: fact('Frames', '/s'), ms: fact('Work', 'ms'), lag: fact('Delay', 'ms'), dist: fact('Distance', 'cm'), blink: fact('Blink', '%'), light: fact('Light', '%'), yaw: fact('Turn', '°'), pitch: fact('Nod', '°'), roll: fact('Tilt', '°') };
  const why = el('p', 'why'), kept = el('p', 'kept');
  const toggle = (key, name) => { const b = plate('chip', name, () => { show[key] = !show[key]; b.setAttribute('aria-pressed', show[key]); dirty = true; }); b.setAttribute('aria-pressed', 'true'); return b; };
  const part = (title, ...inside) => el('section', '', el('h3', '', title), ...inside);

  const slider = (name, min, max, step, value, act, say) => { const i = el('input'), out = el('output', '', say(value)); i.type = 'range'; Object.assign(i, { min, max, step, value }); const l = el('label', 'slide', el('span', '', name), out, i); i.addEventListener('input', () => { out.textContent = say(+i.value); act(+i.value); dirty = true; }); return { l, set(v) { i.value = v; out.textContent = say(v); } }; };
  const D = { cut: Math.log10(1.2), beta: Math.log10(6), ridge: -2 }, num = v => { const n = 10 ** v; return n >= 10 ? n.toFixed(0) : n >= 1 ? n.toFixed(1) : n.toPrecision(1); };
  const S = {
    cut: slider('Steady', -1.5, 1, .05, D.cut, v => eye.smoothing({ mincutoff: 10 ** v }), num),
    beta: slider('Fast jumps', -1, 2, .05, D.beta, v => eye.smoothing({ beta: 10 ** v }), num),
    ridge: slider('Regularise', -4, 1.5, .1, D.ridge, v => { eye.ridge(10 ** v); app.fitted(); }, num)
  };
  const zoneBars = el('div', 'bars'), zoneRow = {};
  for (const z of ZONES) { const i = el('i'), b = el('b', '', '–'); zoneRow[z.id] = { i, b }; zoneBars.append(el('div', '', el('span', '', z.label), el('div', '', i), b)); }
  const zoneNote = el('p', 'kept', 'Share of the last ten seconds.');
  const test = plate('chip act', 'Test zones', async () => { test.disabled = true; try { tested = await app.zoneTest(); } catch { /* left early */ } finally { test.disabled = false; dirty = true; } });

  const tape = plate('chip act', 'Record', () => {
    if (eye.recording) { taped = eye.record(false); tape.firstChild.textContent = 'Record'; tapeNote.textContent = `${taped.length} frames ready to save.`; }
    else { eye.record(true); taped = null; tape.firstChild.textContent = 'Stop'; }
    tape.setAttribute('aria-pressed', !!eye.recording); json.disabled = sheet.disabled = eyes.disabled = !taped?.length;
  });
  const stamp = () => new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  const json = plate('chip act', 'Save JSON', () => save(`eyes-${stamp()}.json`, JSON.stringify(session(taped, { model: eye.model, checked: eye.cal.result, aspect: innerWidth / innerHeight, made: new Date().toISOString() })), 'application/json'));
  const eyes = plate('chip', 'With eye pictures', () => save(`eyes-with-pictures-${stamp()}.json`, JSON.stringify(session(taped, { model: eye.model, checked: eye.cal.result, aspect: innerWidth / innerHeight, made: new Date().toISOString(), full: { learn: eye.cal.samples, checks: eye.cal.checks } })), 'application/json'));
  const sheet = plate('chip act', 'Save CSV', () => save(`eyes-${stamp()}.csv`, csv(taped.map(r => ({ ...r, zone: r.ok && r.x !== null ? app.zone(r) : null }))), 'text/csv'));
  json.disabled = sheet.disabled = eyes.disabled = true;
  const file = el('input'); file.type = 'file'; file.accept = '.json,application/json'; file.className = 'sr'; file.id = 'session-file';
  const pick = el('label', 'chip act', file, el('span', '', 'Replay a file'));
  const tapeNote = el('p', 'kept', 'Where you looked, as numbers. No picture.'); tapeNote.setAttribute('role', 'status');
  file.addEventListener('change', async () => { const f = file.files[0]; file.value = ''; if (!f) return; try { app.replay(readSession(await f.text())); tapeNote.textContent = `Playing ${f.name} on repeat.`; } catch (e) { tapeNote.textContent = e.message; } });

  const from = { camera: plate('chip', 'Webcam', () => app.useCamera()), mouse: plate('chip', 'Mouse test eye', () => app.useMouse()) };
  const panel = el('aside', 'dev',
    el('header', '', el('h2', '', 'Dev tools'), plate('chip', 'Swap side', () => { host.classList.toggle('dev-right'); }), Object.assign(plate('chip', 'Close', () => api.toggle(false)), { title: 'Backquote key' })),
    el('div', 'chips source', from.camera, from.mouse, pick),
    part('Camera', picture, why, el('div', 'chips', toggle('mesh', 'Mesh'), toggle('iris', 'Iris'), toggle('rays', 'Gaze rays'))),
    part('Right now', el('div', 'facts', ...Object.values(F).map(f => f.box)), strip, kept),
    part('Point', pad, el('p', 'key', el('i', 'raw'), 'Raw', el('i', 'smooth'), 'Smoothed', el('i', 'err'), 'Dot error'), el('div', 'chips', toggle('dots', 'Dot errors'))),
    part('Zones', zoneBars, zoneNote, test),
    part('Tuning', S.cut.l, S.beta.l, S.ridge.l, plate('chip', 'Back to normal', () => { S.cut.set(D.cut); S.beta.set(D.beta); S.ridge.set(D.ridge); eye.smoothing({ mincutoff: undefined, beta: undefined }); eye.ridge(undefined); app.fitted(); dirty = true; })),
    part('Session', el('div', 'chips', tape, json, sheet), tapeNote, eyes, el('p', 'kept', 'This one holds a tiny grey picture of each eye, for tuning a replay. Keep it to yourself.')));
  panel.setAttribute('aria-label', 'Dev tools'); panel.hidden = true; panel.tabIndex = -1; host.append(panel);

  function paint(now) {
    if (!open) return;
    raf = requestAnimationFrame(paint);
    if (!dirty && now - painted < 500 || now - painted < 32) return;
    dirty = false; painted = now;
    const row = last, s = row?.s, rows = eye.rows, since = performance.now() - SPAN, recent = []; for (let i = rows.length - 1; i >= 0 && rows[i].t > since; i--) recent.push(rows[i]); recent.reverse();
    drawFace(picture, eye, row, show);
    for (const k of ['camera', 'mouse']) from[k].setAttribute('aria-pressed', eye.source === k); pick.classList.toggle('on', eye.source === 'replay');
    why.textContent = !row ? 'No frames yet.' : row.ok ? row.raw ? 'Tracking' : 'I see your eyes. Pop the dots to track.' : `Frame dropped: ${WHY[row.why] || row.why}`; why.dataset.ok = !!row?.ok;
    const whole = v => Number.isFinite(v) ? Math.round(v) : null;
    F.fps.set(whole(s?.fps)); F.fps.mark(s?.fps < 12 && 'bad'); F.ms.set(Number.isFinite(s?.ms) ? s.ms.toFixed(s.ms < 10 ? 1 : 0) : null); F.lag.set(whole(mid(recent.slice(-30).map(r => r.lag)))); F.dist.set(whole(s?.head?.distance)); F.blink.set(whole(s?.blink * 100)); F.light.set(whole(s?.light * 100)); F.yaw.set(whole(s?.head?.yaw)); F.pitch.set(whole(s?.head?.pitch)); F.roll.set(whole(s?.head?.roll));
    timeline(recent); point(recent); zones(recent);
    if (eye.recording) tapeNote.textContent = `Recording. ${eye.recording.length} frames.`;
  }
  function timeline(recent) {
    const g = strip.getContext('2d'), w = strip.width, h = strip.height, now = performance.now(); g.fillStyle = '#0a1a38'; g.fillRect(0, 0, w, h);
    const x = t => w - (now - t) / SPAN * w, lost = {};
    for (const r of recent) { if (!r.ok) lost[r.why] = (lost[r.why] || 0) + 1; g.fillStyle = r.ok ? 'rgba(46,167,255,.5)' : TONE[r.why] || '#ff4059'; g.fillRect(x(r.t), r.ok ? 60 : 0, 2.4, r.ok ? h - 60 : h); }
    g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); recent.forEach((r, i) => { const y = 54 - Math.min(1, r.lag / 200) * 48; i ? g.lineTo(x(r.t), y) : g.moveTo(x(r.t), y); }); g.stroke();
    const n = Object.values(lost).reduce((p, q) => p + q, 0), names = { blink: 'blink', 'no-face': 'no face', 'two-faces': 'two faces', 'too-dark': 'dark', 'turned-away': 'turned away', 'too-far': 'far' };
    kept.textContent = recent.length ? `White line: delay. Dropped ${n} of ${recent.length}${n ? `: ${Object.entries(lost).map(([k, v]) => `${v} ${names[k] || k}`).join(', ')}` : ''}.` : 'Ten seconds of frames show here.';
  }
  function point(recent) {
    const g = pad.getContext('2d'), w = pad.width, h = pad.height; g.fillStyle = '#0a1a38'; g.fillRect(0, 0, w, h);
    g.lineWidth = 1.5; g.strokeStyle = 'rgba(160,195,255,.32)'; for (const z of ZONES) g.strokeRect(z.x0 * w, z.y0 * h, (z.x1 - z.x0) * w, (z.y1 - z.y0) * h);
    if (show.dots) { arrows(g, w, h, eye.cal.fitted?.points, '#ffd34d'); arrows(g, w, h, eye.cal.result?.points, '#ff6b7f'); }
    const tail = recent.slice(-45).filter(r => r.raw), line = (of, color, wide) => { g.strokeStyle = color; g.lineWidth = wide; g.lineJoin = 'round'; g.beginPath(); tail.forEach((r, i) => { const p = of(r); i ? g.lineTo(p.x * w, p.y * h) : g.moveTo(p.x * w, p.y * h); }); g.stroke(); const e = tail.at(-1); if (e) { const p = of(e); g.fillStyle = color; g.beginPath(); g.arc(p.x * w, p.y * h, wide * 3, 0, 7); g.fill(); } };
    line(r => r.raw, 'rgba(46,167,255,.85)', 2); line(r => r, '#fa9c1e', 3.4);
  }
  function zones(recent) {
    const good = recent.filter(r => r.ok && r.x !== null), n = {}; for (const r of good) { const z = app.zone(r); n[z] = (n[z] || 0) + 1; }
    for (const z of ZONES) { const share = tested ? tested[z.id]?.n ? tested[z.id].hit / tested[z.id].n : null : good.length ? (n[z.id] || 0) / good.length : null; zoneRow[z.id].i.style.transform = `scaleX(${share || 0})`; zoneRow[z.id].b.textContent = share === null ? '–' : `${Math.round(share * 100)}%`; }
    zoneNote.textContent = tested ? 'How often you landed inside each zone in the test.' : 'Share of the last ten seconds.';
  }

  const api = {
    get open() { return open; },
    toggle(on = !open) {
      if (on === open || on && app.locked()) return; open = on; panel.hidden = !on; host.classList.toggle('has-dev', on); app.devChanged(on);
      if (on) { off = eye.on(r => { last = r; dirty = true; }); raf = requestAnimationFrame(paint); panel.focus({ preventScroll: true }); } else { off?.(); cancelAnimationFrame(raf); app.devButton.focus({ preventScroll: true }); }
    },
    forget() { tested = null; if (eye.model?.ridge > 0) S.ridge.set(Math.log10(eye.model.ridge)); last = null; dirty = true; }
  };
  return api;
}
