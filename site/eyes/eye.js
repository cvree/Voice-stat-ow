// One eye, whatever drives it: the webcam, the mouse, or a saved session. It turns samples into points and hands them on.
import { fit, predict, smoother, check } from './gaze.js';
import { mouseSample, toScreen } from './kit.js';
import { here } from './dom.js';

const KEEP = 60 * 30 * 3; // three minutes of points for the dev tools

export function createEye() {
  const heard = new Set(), rows = [];
  let source = 'none', model = null, smooth = smoother(), stopSource = null, stream = null, video = null, tracker = null, onBroken = null, paused = false, recording = null, run = 0;
  let cal = { samples: [], checks: [], result: null, fitted: null, ridge: undefined };
  const tune = {};

  function take(s) {
    if (paused) return;
    // The tracker stamps with the time of day. The page counts from when it opened, and so do the dots.
    if (s.t > 1e11) s = { ...s, t: s.t - performance.timeOrigin };
    const now = performance.now(), row = { t: s.t, ok: s.ok, why: s.ok ? null : s.why, raw: null, x: null, y: null, s, lag: Math.max(0, now - s.t) };
    // A saved session without eye pictures brings its points along. Everything else works them out here.
    if (s.ok && (s.raw || model && s.features?.length)) {
      const raw = model && s.features?.length ? predict(model, s.features) : s.raw;
      if (Number.isFinite(raw.x) && Number.isFinite(raw.y)) { row.raw = raw; Object.assign(row, smooth(s.t, raw.x, raw.y)); }
    }
    if (rows.push(row) > KEEP) rows.splice(0, 600);
    recording?.push(row);
    for (const f of heard) f(row);
  }

  function end() {
    run++; stopSource?.(); stopSource = null; paused = false;
    tracker?.close(); tracker = null;
    stream?.getTracks().forEach(t => { t.onended = null; t.stop(); }); stream = null;
    if (video) { video.pause(); video.srcObject = null; } video = null;
    source = 'none'; onBroken = null; rows.length = 0; smooth.reset(); recording = null;
  }

  async function track(mine) {
    const { createTracker } = await import('./engine.js');
    const made = await createTracker({ video, onSample: take, onState: s => { if (s === 'error' && mine === run) onBroken?.(); } });
    if (mine !== run) { made.close(); throw Object.assign(new Error('stopped'), { name: 'Stopped' }); }
    tracker = made; made.start();
  }

  return {
    get source() { return source; }, get model() { return model; }, get cal() { return cal; }, get rows() { return rows; }, get tune() { return tune; }, get stream() { return stream; }, get video() { return video; },
    get recording() { return recording; }, stats: () => tracker?.stats?.() || null,
    on(f) { heard.add(f); return () => heard.delete(f); },
    end,

    /** Asks for the camera. Call it from a press, never on load. */
    async camera({ onLost, onSeen, onError } = {}) {
      end(); const mine = run;
      if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('no camera api'), { name: 'Unsupported' });
      const { CAMERA } = await import('./engine.js');
      const got = await navigator.mediaDevices.getUserMedia(CAMERA);
      // Stopped while the browser was still asking: hand the camera straight back.
      if (mine !== run) { got.getTracks().forEach(t => t.stop()); throw Object.assign(new Error('stopped'), { name: 'Stopped' }); }
      stream = got; source = 'camera'; onSeen?.();
      got.getVideoTracks()[0].onended = () => { end(); onLost?.(); };
      video = document.createElement('video'); video.muted = true; video.playsInline = true; video.srcObject = got; onBroken = onError;
      try { await video.play(); } catch (e) { if (mine === run) throw e; }
      if (mine !== run) throw Object.assign(new Error('stopped'), { name: 'Stopped' });
      await track(mine);
    },
    /** A new reader on the same camera, after the last one failed. */
    async restart() { tracker?.close(); tracker = null; smooth.reset(); await track(run); },
    /** The mouse, made as shaky as a webcam. Good enough to try everything without one. */
    mouse() {
      end(); source = 'mouse';
      const p = { x: .5, y: .5 };
      const move = e => Object.assign(p, toScreen({ x: e.clientX / innerWidth, y: e.clientY / innerHeight }, here()));
      addEventListener('pointermove', move, { passive: true }); addEventListener('pointerdown', move, { passive: true });
      const beat = setInterval(() => take(mouseSample(p, performance.now())), 33);
      stopSource = () => { clearInterval(beat); removeEventListener('pointermove', move); removeEventListener('pointerdown', move); };
      return p;
    },
    /** Plays a saved session again and again, at the speed it happened. */
    replay(file) {
      end(); source = 'replay'; model = file.model || null;
      const list = file.samples, length = list.at(-1).t + 400; let i = 0, from = performance.now();
      const beat = setInterval(() => {
        const now = performance.now();
        if (now - from > length) { from = now; i = 0; smooth.reset(); }
        while (i < list.length && list[i].t <= now - from) { const s = list[i++]; take({ ...s, t: from + s.t, landmarks: null }); }
      }, 16);
      stopSource = () => clearInterval(beat);
    },
    /** While a map is recorded nothing is worked out, so the game keeps the computer. */
    pause(on) { paused = on; if (tracker) on ? tracker.stop() : tracker.start(); smooth.reset(); },

    use(next, result = null) { model = next; cal = { samples: [], checks: [], result, fitted: null, ridge: cal.ridge }; smooth.reset(); },
    learn(samples) { cal = { samples, aspect: cal.aspect, checks: [], result: null, fitted: null, ridge: cal.ridge }; this.refit(); },
    refit() {
      if (!cal.samples.length) return;
      model = fit(cal.samples, cal.ridge === undefined ? undefined : { ridge: cal.ridge }); smooth.reset();
      cal.fitted = check(model, cal.samples.filter(s => s.dot !== undefined), { aspect: cal.aspect });
      if (cal.checks.length) cal.result = check(model, cal.checks, { aspect: cal.aspect });
    },
    /** Dots from a full session, so the dev tools can fit them again. */
    relearn(samples, checks) { cal = { samples, aspect: cal.aspect, checks, result: cal.result, fitted: null, ridge: undefined }; this.refit(); },
    set model(m) { model = m; smooth.reset(); },
    /** Marks the model against new points. */
    test(dots, aspect) { cal.aspect = aspect; cal.checks = dots.flatMap(d => d.samples); return cal.result = check(model, cal.checks, { aspect }); },
    smoothing(options) { Object.assign(tune, options); smooth = smoother(tune); },
    ridge(value) { cal.ridge = value; this.refit(); },
    record(on) { if (on) { recording = []; return null; } const done = recording; recording = null; return done; }
  };
}
