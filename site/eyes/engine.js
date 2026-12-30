// Webcam in, eye samples out, all on this device. The face model and its runtime are in vendor/, so nothing is fetched from another host.
import { featuresOf, focal, CROP } from './gaze.js';

const here = new URL('./vendor/mediapipe/', import.meta.url).href;

// What to ask getUserMedia for. More pixels on the eyes is the cheapest accuracy there is.
export const CAMERA = { audio: false, video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 }, facingMode: 'user' } };

export async function localReader() {
  const { FaceLandmarker } = await import('./vendor/mediapipe/vision_bundle.mjs');
  // CPU on purpose: the same numbers on every machine, and calibration and replay must read a face the same way.
  const model = await FaceLandmarker.createFromOptions(
    { wasmLoaderPath: here + 'vision_wasm_internal.js', wasmBinaryPath: here + 'vision_wasm_internal.wasm' },
    { baseOptions: { modelAssetPath: here + 'face_landmarker.task', delegate: 'CPU' }, runningMode: 'VIDEO', numFaces: 2, outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true });
  const canvas = (w, h) => { const c = typeof document === 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h }); return c.getContext('2d', { willReadFrequently: true }); };
  const reader = { model, clock: 0, small: canvas(48, 36), eye: canvas(CROP.w, CROP.h) };
  return { dead: false, read: (source, W, H, t) => readFrame(reader, source, W, H, t), close: () => model.close() };
}

function workerReader() {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./worker.js', import.meta.url)), waiting = new Map(); let id = 0, made = null;
    // A worker that failed never answers again, so it is marked and nobody waits on it or uses it twice.
    const fail = e => { if (made) made.dead = true; for (const w of waiting.values()) w.reject(e); waiting.clear(); worker.terminate(); reject(e); };
    worker.onerror = e => fail(new Error(e.message || 'The eye reader stopped.'));
    worker.onmessageerror = () => fail(new Error('The eye reader stopped.'));
    worker.onmessage = ({ data }) => {
      if (data.failed) return fail(new Error(data.failed));
      if (data.ready) return resolve(made = {
        dead: false,
        async read(source, width, height, t) {
          if (made.dead) throw new Error('The eye reader stopped.');
          const frame = await createImageBitmap(source);
          if (made.dead) { frame.close(); throw new Error('The eye reader stopped.'); }
          return new Promise((ok, no) => { waiting.set(++id, { resolve: ok, reject: no }); worker.postMessage({ id, frame, width, height, t }, [frame]); });
        },
        close: () => fail(new Error('The eye reader was closed.')),
      });
      const w = waiting.get(data.id); waiting.delete(data.id);
      if (data.error) w?.reject(new Error(data.error)); else w?.resolve(data.sample);
    };
  });
}

// Loading takes a second or two, so a closed tracker leaves its reader for the next one.
const spare = [];
const takeReader = async () => { while (spare.length) { const r = spare.pop(); if (!r.dead) return r; } return workerReader().catch(() => localReader()); };
const giveBack = reader => { if (!reader.dead && spare.length < 1) spare.push(reader); else reader.close(); };

const LIMITS = { light: 0.07, yaw: 35, pitch: 32, iris: 5.5, blink: 0.5, second: 0.5 };
const deg = r => r * 180 / Math.PI;

function brightness(ctx, source, box) {
  const { width: w, height: h } = ctx.canvas;
  ctx.drawImage(source, box.x, box.y, box.w, box.h, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data; let sum = 0;
  for (let i = 0; i < d.length; i += 4) sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
  return sum / (d.length / 4) / 255;
}

// The eye turned level and scaled to one size, in grey.
function cropEye(ctx, source, a, b) {
  const { w, h, span } = CROP, wide = Math.hypot(b.x - a.x, b.y - a.y) || 1, s = span / wide;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h);
  ctx.translate(w / 2, h / 2); ctx.scale(s, s); ctx.rotate(-Math.atan2(b.y - a.y, b.x - a.x)); ctx.translate(-(a.x + b.x) / 2, -(a.y + b.y) / 2);
  ctx.imageSmoothingQuality = 'high'; ctx.drawImage(source, 0, 0);
  const d = ctx.getImageData(0, 0, w, h).data, out = new Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
  return out;
}

function readFrame(reader, source, W, H, t) {
  const began = performance.now();
  // The model wants a clock that only goes forward, whatever the video does.
  reader.clock = Math.max(reader.clock + 1, Math.round(began));
  const found = reader.model.detectForVideo(source, reader.clock);
  const size = l => Math.hypot((l[454].x - l[234].x) * W, (l[454].y - l[234].y) * H);
  const order = found.faceLandmarks.map((l, i) => ({ i, size: size(l) })).sort((a, b) => b.size - a.size);
  const out = { t, ok: false, why: 'no-face', features: [], blink: 0, head: { yaw: 0, pitch: 0, roll: 0, distance: 0 }, eyes: { left: { x: 0, y: 0 }, right: { x: 0, y: 0 } }, landmarks: null, light: 0, ms: 0, fps: 0 };
  if (!order.length) {
    out.light = brightness(reader.small, source, { x: 0, y: 0, w: W, h: H });
    if (out.light < LIMITS.light) out.why = 'too-dark';
    out.ms = performance.now() - began; return out;
  }
  const landmarks = found.faceLandmarks[order[0].i], M = found.facialTransformationMatrixes[order[0].i].data;
  const blend = {}; for (const c of found.faceBlendshapes[order[0].i].categories) blend[c.categoryName] = c.score;
  const px = i => ({ x: landmarks[i].x * W, y: landmarks[i].y * H });
  const gap = (a, b) => Math.hypot(px(a).x - px(b).x, px(a).y - px(b).y);
  const xs = landmarks.map(p => p.x), ys = landmarks.map(p => p.y);
  const x0 = Math.max(0, Math.min(...xs)), y0 = Math.max(0, Math.min(...ys)), x1 = Math.min(1, Math.max(...xs)), y1 = Math.min(1, Math.max(...ys));
  const iris = Math.max(gap(469, 471), gap(474, 476));
  Object.assign(out, {
    landmarks,
    blink: Math.max(0, Math.min(1, (blend.eyeBlinkLeft + blend.eyeBlinkRight) / 2)),
    // Distance comes from the iris, which is 11.7 mm wide in nearly every adult; the lens is a guess.
    head: { yaw: deg(Math.atan2(M[8], M[10])), pitch: deg(Math.asin(Math.max(-1, Math.min(1, -M[9])))), roll: deg(Math.atan2(M[1], M[0])), distance: focal(W, H) * 1.17 / iris },
    eyes: { left: { x: landmarks[473].x, y: landmarks[473].y }, right: { x: landmarks[468].x, y: landmarks[468].y } },
    light: brightness(reader.small, source, { x: x0 * W, y: y0 * H, w: Math.max(1, (x1 - x0) * W), h: Math.max(1, (y1 - y0) * H) }),
  });
  const pixels = [cropEye(reader.eye, source, px(33), px(133)), cropEye(reader.eye, source, px(362), px(263))];
  out.features = featuresOf({ landmarks, matrix: M, pixels, width: W, height: H });
  out.why = order[1] && order[1].size > order[0].size * LIMITS.second ? 'two-faces'
    : out.light < LIMITS.light ? 'too-dark'
    : iris < LIMITS.iris ? 'too-far'
    : Math.abs(out.head.yaw) > LIMITS.yaw || Math.abs(out.head.pitch) > LIMITS.pitch ? 'turned-away'
    : out.blink > LIMITS.blink ? 'blink' : null;
  out.ok = !out.why && out.features.every(Number.isFinite);
  out.ms = performance.now() - began;
  return out;
}

const hasFrameClock = typeof HTMLVideoElement !== 'undefined' && 'requestVideoFrameCallback' in HTMLVideoElement.prototype;
function onFrame(video, work) {
  if (hasFrameClock) { const id = video.requestVideoFrameCallback((now, meta) => work(meta.mediaTime)); return () => video.cancelVideoFrameCallback(id); }
  const id = requestAnimationFrame(() => work(video.currentTime)); return () => cancelAnimationFrame(id);
}

// States: loading, ready, running, hidden (the tab is behind something, so frames are not trustworthy), stopped, closed, error.
export async function createTracker({ video, onSample, onState }) {
  const say = s => onState?.(s);
  say('loading');
  const reader = await takeReader();
  let running = false, cancel = null, shut = false, lastTime = -1, times = [], busy = false, turn = 0;
  const tally = { frames: 0, ok: 0, ms: 0, why: {} };
  const next = () => { cancel = onFrame(video, tick); };
  // A frame that arrives while the last one is still being read is dropped, never queued: old eyes are no use live.
  async function tick(mediaTime) {
    if (!running) return;
    next();
    if (busy || video.readyState < 2 || !video.videoWidth || mediaTime === lastTime) return;
    lastTime = mediaTime; busy = true; const mine = turn;
    try {
      const s = await reader.read(video, video.videoWidth, video.videoHeight, performance.timeOrigin + performance.now());
      if (!running || mine !== turn) return;
      const now = performance.now(); times.push(now); while (now - times[0] > 1000) times.shift();
      s.fps = times.length > 1 ? (times.length - 1) * 1000 / (now - times[0]) : 0;
      tally.frames++; tally.ms += s.ms; if (s.ok) tally.ok++; else tally.why[s.why] = (tally.why[s.why] || 0) + 1;
      tally.fps = s.fps;
      onSample?.(s);
    } catch (e) {
      // One frame it cannot take is enough: a reader in doubt is thrown away and the page offers a new one.
      if (running && mine === turn) { reader.dead = true; running = false; cancel?.(); console.error(e); say('error'); }
    }
    finally { busy = false; }
  }
  const seen = () => { if (running) say(document.hidden ? 'hidden' : 'running'); };
  document.addEventListener('visibilitychange', seen);
  say('ready');
  return {
    start() { if (running || shut) return; if (reader.dead) return say('error'); running = true; turn++; times = []; lastTime = -1; say(document.hidden ? 'hidden' : 'running'); next(); },
    stop() { if (!running) return; running = false; cancel?.(); say('stopped'); },
    close() { if (shut) return; this.stop(); shut = true; document.removeEventListener('visibilitychange', seen); giveBack(reader); say('closed'); },
    stats() { return { frames: tally.frames, ok: tally.ok, readable: tally.frames ? tally.ok / tally.frames : 0, ms: tally.frames ? tally.ms / tally.frames : 0, fps: tally.fps || 0, why: { ...tally.why } }; },
  };
}

const RATE = 16; // samples per second of recording: enough to see a glance, and half the work of every frame
const stopped = () => new DOMException('Stopped', 'AbortError');
const once = (target, name, signal) => new Promise((resolve, reject) => {
  const done = f => v => { target.removeEventListener(name, ok); target.removeEventListener('error', bad); signal?.removeEventListener('abort', halt); f(v); };
  const ok = done(resolve), bad = done(() => reject(new Error('This video could not be read.'))), halt = done(() => reject(stopped()));
  target.addEventListener(name, ok); target.addEventListener('error', bad); signal?.addEventListener('abort', halt);
});

// Samples come without landmarks: 478 points a frame would fill the memory over a whole map.
// Plays the recording as fast as this machine can read it, on a few threads. A hidden tab gets no frames, so it waits there and carries on when shown.
export async function analyse(blobOrUrl, { onProgress, signal, startedAt = 0 } = {}) {
  if (signal?.aborted) throw stopped();
  const own = typeof blobOrUrl !== 'string', url = own ? URL.createObjectURL(blobOrUrl) : blobOrUrl;
  const video = document.createElement('video');
  Object.assign(video, { muted: true, playsInline: true, preload: 'auto' });
  const readers = []; let cancel, over = false, seen, halt;
  try {
    const loaded = once(video, 'loadeddata', signal); video.src = url; await loaded;
    let length = video.duration;
    if (!Number.isFinite(length)) { // MediaRecorder writes no length, so look for the end once
      const sought = once(video, 'seeked', signal); video.currentTime = 1e7; await sought;
      length = video.currentTime;
      const back = once(video, 'seeked', signal); video.currentTime = 0; await back;
    }
    readers.push(await takeReader());
    if (signal?.aborted) throw stopped();
    // Extra readers join as they load. Half the processor at most: someone may be queueing for the next map.
    const extra = Math.min(3, Math.floor((navigator.hardwareConcurrency || 2) / 2)) - 1;
    for (let i = 0; i < extra; i++) workerReader().then(r => { if (over) r.close(); else { readers.push(r); free.push(r); } }, () => {});
    const free = [...readers];
    return await new Promise((resolve, reject) => {
      const samples = [], going = new Set(); let last = -1, gap = 1 / RATE, done = 0;
      halt = () => reject(stopped());
      seen = () => { if (document.hidden) video.pause(); else video.play().catch(() => {}); };
      signal?.addEventListener('abort', halt); document.addEventListener('visibilitychange', seen);
      video.addEventListener('error', () => reject(new Error('This video could not be read.')));
      video.addEventListener('ended', () => Promise.all(going).then(() => { onProgress?.(1); resolve(samples.sort((a, b) => a.t - b.t)); }));
      const work = time => {
        if (over) return;
        cancel = onFrame(video, work);
        if (last >= 0 && time - last < 0.9 / RATE) return;
        // Speed follows the machine: play faster while the samples stay close enough together.
        const late = last < 0 ? gap : time - last;
        if (!free.length) return;
        gap += 0.2 * (late - gap); video.playbackRate = Math.max(0.5, Math.min(8, video.playbackRate * (1 + 0.15 * (1.25 / RATE / gap - 1))));
        last = time;
        const reader = free.shift();
        const job = reader.read(video, video.videoWidth, video.videoHeight, startedAt + time * 1000)
          .then(s => { s.fps = 1 / gap; s.landmarks = null; samples.push(s); free.push(reader); if (!over) onProgress?.(done = Math.max(done, Math.min(0.999, time / length))); }).catch(e => { reader.dead = true; reject(e); }).finally(() => going.delete(job));
        going.add(job);
      };
      cancel = onFrame(video, work);
      if (!document.hidden) video.play().catch(reject);
    });
  } finally {
    over = true; cancel?.(); signal?.removeEventListener('abort', halt); document.removeEventListener('visibilitychange', seen);
    video.pause(); video.removeAttribute('src'); video.load(); if (own) URL.revokeObjectURL(url);
    readers.forEach(giveBack);
  }
}
