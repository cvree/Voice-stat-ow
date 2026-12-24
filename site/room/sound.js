// Fight Room's sounds, all synthesised here: no samples and nothing copied from the game.
// Off until the player taps the sound button. play() is safe to call at any time.
const KEY = 'fightroom.sound';
let ctx = null, bus = null, hiss = null, wokeAt = 0;
const last = {};

// tone() and noise() both take: at (seconds from now), dur, gain, attack, hold (time at full level), and a filter { type, f, to, q } that may sweep.
function shape(source, { at = 0, dur, gain, attack = .003, hold = 0, filter }) {
  const t = ctx.currentTime + at, amp = ctx.createGain(), chain = [source];
  if (filter) {
    const f = ctx.createBiquadFilter();
    f.type = filter.type || 'lowpass'; f.Q.value = filter.q ?? .7;
    f.frequency.setValueAtTime(filter.f, t);
    if (filter.to) f.frequency.exponentialRampToValueAtTime(filter.to, t + dur * (filter.by ?? 1));
    chain.push(f);
  }
  chain.push(amp);
  amp.gain.setValueAtTime(0, t);
  amp.gain.linearRampToValueAtTime(gain, t + attack);
  amp.gain.setValueAtTime(gain, t + attack + hold);
  amp.gain.exponentialRampToValueAtTime(gain * .001, t + dur);
  chain.reduce((a, b) => a.connect(b)).connect(bus);
  source.onended = () => chain.forEach(n => n.disconnect());
  source.start(t); source.stop(t + dur + .01);
}
function tone(freq, o) {
  const osc = ctx.createOscillator(), t = ctx.currentTime + (o.at || 0);
  osc.type = o.type || 'sine'; osc.detune.value = o.detune || 0;
  osc.frequency.setValueAtTime(freq, t);
  if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + (o.glide || o.dur));
  shape(osc, o);
}
function noise(o) {
  if (!hiss) {
    hiss = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    hiss.getChannelData(0).forEach((_, i, d) => { d[i] = Math.random() * 2 - 1; });
  }
  shape(new AudioBufferSourceNode(ctx, { buffer: hiss, loop: true }), o);
}

// Struck metal: partials that do not line up with the note, the high ones dying first.
const metal = (f, at, gain, dur) => [[1, 1], [2.76, .5], [5.4, .22]].forEach(([k, g]) => tone(f * k, { at, gain: gain * g, dur: dur / Math.sqrt(k) }));
// Brass: two saws a hair apart, brightening as the note speaks.
const brass = (f, at, gain, dur) => [-6, 6].forEach(detune => tone(f, { type: 'sawtooth', detune, at, gain, dur, attack: .03, hold: dur * .35, filter: { f: f * 1.5, to: f * 7, by: .25, q: 1 } }));
const bell = (f, at, gain, dur) => { tone(f, { type: 'triangle', at, gain, dur }); tone(f * 2, { at, gain: gain * .4, dur: dur * .6 }); };

const D3 = 146.8, F3 = 174.6, A3 = 220, D4 = 293.7, A4 = 440, D5 = 587.3, FS5 = 740, G5 = 784, A5 = 880, D6 = 1174.7, FS6 = 1480, A6 = 1760, D7 = 2349.3;
const SOUNDS = {
  line() { tone(1250, { to: 850, dur: .045, gain: .16 }); },
  kill() {
    noise({ dur: .025, gain: .5, attack: .001, filter: { type: 'highpass', f: 4500 } });
    metal(A5 * 1.5, 0, .42, .16);
    metal(D6 * 1.5, .075, .55, .42);
  },
  loss() {
    tone(190, { type: 'triangle', to: 70, glide: .14, dur: .38, hold: .05, gain: .85 });
    tone(380, { type: 'square', to: 150, dur: .16, gain: .7, filter: { f: 1200, to: 300 } }); // the part a phone can play
  },
  ult() {
    noise({ dur: .46, gain: 1.1, attack: .4, filter: { type: 'bandpass', f: 300, to: 4200, q: 1.6 } });
    tone(D3, { type: 'sawtooth', to: D5, dur: .46, gain: .26, attack: .4, filter: { f: 400, to: 4000 } });
    tone(210, { at: .42, type: 'triangle', to: 55, glide: .13, dur: .4, gain: .9 });
    noise({ at: .42, dur: .26, gain: 1, attack: .002, filter: { f: 6000, to: 500 } });
    metal(D5, .42, .34, .45);
  },
  ready() { [D6, A6, D7].forEach((f, i) => bell(f, i * .045, .34, .32)); noise({ dur: .3, gain: .08, attack: .1, filter: { type: 'highpass', f: 6000 } }); },
  win() {
    brass(A3, 0, .3, .22); brass(D4, .15, .32, .24);
    [D4, A4, D5, FS5].forEach(f => brass(f, .32, .2, 1.2));
    tone(D3 / 2, { at: .32, type: 'triangle', to: D3 / 2, dur: .9, gain: .4 });
  },
  defeat() {
    [[A3, 0, .34], [F3, .22, .36], [D3, .46, .8]].forEach(([f, at, dur]) => [-7, 7].forEach(detune =>
      tone(f, { type: 'sawtooth', detune, at, dur, to: f * .94, gain: .52, attack: .02, hold: dur * .3, filter: { f: f * 9, to: f * 2 } })));
  },
  lock() {
    noise({ dur: .025, gain: 1.4, attack: .001, filter: { type: 'bandpass', f: 2600, q: 1 } });
    tone(420, { at: .035, type: 'square', to: 190, dur: .06, gain: .42, attack: .001, filter: { f: 2600 } });
  },
  reveal() { // a held fourth that lets go into the third
    noise({ dur: .16, gain: .3, attack: .14, filter: { type: 'bandpass', f: 900, to: 3500, q: 1.2 } });
    tone(G5, { at: .14, type: 'triangle', to: FS5, glide: .1, dur: .46, gain: .48 });
    tone(D5, { at: .14, type: 'triangle', dur: .46, gain: .4 });
  },
  best() { [D5, A5, FS6, D7].forEach((f, i) => bell(f, i * .07, .42, i === 3 ? .45 : .2)); },
  step() { tone(A5, { type: 'triangle', dur: .05, gain: .26 }); tone(D6, { at: .055, type: 'triangle', dur: .09, gain: .34 }); }
};

// Only ever called from a tap or a key press: browsers refuse to start audio otherwise.
function wake() {
  if (!globalThis.AudioContext) return;
  if (!ctx) {
    ctx = new AudioContext(); hiss = null;
    const squash = new DynamicsCompressorNode(ctx, { threshold: -14, ratio: 12, attack: .001, release: .15 });
    bus = new GainNode(ctx, { gain: .25 });
    bus.connect(squash).connect(ctx.destination);
  }
  if (ctx.state !== 'running') { wokeAt = performance.now(); ctx.resume()?.catch(() => {}); }
}
function quiet() { const old = ctx; ctx = null; old?.close()?.catch(() => {}); }
const guard = fn => { try { return fn(); } catch { return undefined; } };

export const sound = {
  on: guard(() => localStorage.getItem(KEY) === 'on') || false,
  toggle() {
    sound.on = !sound.on;
    guard(() => localStorage.setItem(KEY, sound.on ? 'on' : 'off'));
    guard(sound.on ? wake : quiet);
    return sound.on;
  },
  play(name) {
    // Right after a tap the context may still be starting; anything later than that stays silent.
    const now = performance.now();
    if (!sound.on || !ctx || document.hidden || !Object.hasOwn(SOUNDS, name) || ctx.state !== 'running' && now - wokeAt > 400 || now - (last[name] ?? -Infinity) < 40) return;
    last[name] = now;
    guard(SOUNDS[name]);
  }
};
// Remembered as on, back from another app, or cut off by a phone call: the next touch brings it back.
for (const type of ['pointerup', 'keydown']) addEventListener(type, () => { if (sound.on && ctx?.state !== 'running') guard(wake); }, true);
document.addEventListener('visibilitychange', () => { if (document.hidden) guard(quiet); });
