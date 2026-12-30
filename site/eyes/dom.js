import { placed } from './kit.js';

export const $ = id => document.getElementById(id);
export const el = (tag, className = '', ...inside) => { const e = document.createElement(tag); if (className) e.className = className; e.append(...inside.filter(x => x !== null && x !== undefined && x !== false)); return e; };
export const plate = (className, label, act) => { const b = el('button', className, el('span', '', label)); b.type = 'button'; if (act) b.addEventListener('click', act); return b; };
export const img = (src, className = '') => { const i = el('img', className); i.src = src; i.alt = ''; i.decoding = 'async'; return i; };
export const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const wait = (ms, signal) => new Promise((done, stop) => { if (signal?.aborted) return stop(signal.reason); const n = setTimeout(done, ms); signal?.addEventListener('abort', () => { clearTimeout(n); stop(signal.reason); }, { once: true }); });
export function save(name, text, type) { const a = el('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }

/** Which part of the screen this page covers right now. */
export function here() {
  const w = innerWidth, h = innerHeight;
  if (document.fullscreenElement) return { sw: w, sh: h, x: 0, y: 0, w, h };
  return placed({ left: screenX, top: screenY, outerWidth, outerHeight, w, h }, screen);
}
/** Tells one monitor from another. Dots popped on one say nothing about the next. */
export const monitor = () => `${screen.width}x${screen.height}@${screen.availLeft || 0},${screen.availTop || 0}`;
