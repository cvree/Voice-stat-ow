// The dot game. One dot at a time shrinks to a point while the eyes rest on it, then pops.
import { glide, toScreen } from './kit.js';
import { el, here, still, wait } from './dom.js';

const SETTLE = 480, NEED = 700;

/** Runs through dots and returns the samples taken on each. A dot waits until it has seen the eyes. */
export async function runDots(stage, eye, dots, { signal, tone = '', onDot, first = 0 } = {}) {
  const calm = still(), pips = el('div', `pips ${tone}`, ...dots.map(() => el('i'))), say = el('p', 'hint'); say.setAttribute('role', 'status');
  const field = el('div', `field ${tone}`, pips, say); stage.append(field);
  const done = [];
  try {
    for (const [i, d] of dots.entries()) {
      const dot = el('div', 'dot', el('i'), el('b')); dot.style.left = `${d.x * 100}%`; dot.style.top = `${d.y * 100}%`; field.append(dot);
      const goal = toScreen(d, here()), got = [];
      let from = performance.now(), began = false, lost = 0;
      const off = eye.on(row => {
        const p = eye.source === 'mouse' ? row.s.features : null;
        // The mouse stands in for the eye, so the dot waits for it to arrive.
        if (p && Math.hypot(p[0] / .9 + .5 - goal.x, p[1] / .8 + .5 - goal.y) > .09) { from = performance.now(); got.length = 0; return; }
        if (row.ok) { lost = 0; if (row.t - from > SETTLE && row.s.features?.length) got.push({ x: goal.x, y: goal.y, features: row.s.features, dot: first + i }); }
        else if (row.why !== 'blink') lost++;
      });
      if (!calm) dot.classList.add('shrink');
      try {
        while (true) {
          await wait(40, signal);
          const age = performance.now() - from;
          if (age > SETTLE && !began) { began = true; dot.classList.add('near'); }
          if (age > SETTLE + NEED && got.length >= 7) break;
          say.textContent = lost > 12 ? 'I lost your eyes. Face the screen.' : age > 5200 ? 'Keep looking at the dot.' : eye.source === 'mouse' && !began && age < 60 && i === 0 ? 'Put the mouse on the dot.' : say.textContent && lost === 0 && began ? '' : say.textContent;
        }
      } finally { off(); }
      done.push({ x: goal.x, y: goal.y, samples: got }); pips.children[i].className = 'on'; onDot?.(i);
      dot.className = 'dot pop'; if (!calm) burst(dot); setTimeout(() => dot.remove(), 360);
      await wait(calm ? 60 : 170, signal);
    }
    return done;
  } finally { field.remove(); }
}

function burst(dot) {
  for (let i = 0; i < 9; i++) { const s = el('s'); const a = i / 9 * 2 * Math.PI; dot.append(s); s.animate([{ transform: `rotate(${a}rad) translateX(10px) scaleX(1)`, opacity: 1 }, { transform: `rotate(${a}rad) translateX(66px) scaleX(.2)`, opacity: 0 }], { duration: 330, easing: 'cubic-bezier(.1,.8,.3,1)', fill: 'forwards' }); }
}

/** One target glides around the screen. Eyes trail a moving thing by about a tenth of a second, so each sample is paired with where it was. */
export async function follow(stage, eye, { signal, ms = 11000 } = {}) {
  if (still()) return [];
  const dot = el('div', 'dot glide near', el('i'), el('b')), bar = el('div', 'fuse', el('i')), say = el('p', 'hint', 'Follow it.');
  const field = el('div', 'field', bar, say, dot); stage.append(field);
  const from = performance.now() + 700, got = [];
  const off = eye.on(row => {
    const u = (row.t - 100 - from) / ms;
    if (row.ok && u > .03 && u < 1 && row.s.features?.length) got.push({ ...toScreen(glide(u), here()), features: row.s.features, w: .1 });
  });
  try {
    while (true) {
      const u = Math.max(0, (performance.now() - from) / ms), p = glide(Math.min(1, u));
      dot.style.left = `${p.x * 100}%`; dot.style.top = `${p.y * 100}%`; bar.firstChild.style.transform = `scaleX(${1 - Math.min(1, u)})`;
      if (u >= 1) return got;
      await new Promise(requestAnimationFrame); signal?.throwIfAborted();
    }
  } finally { off(); field.remove(); }
}
