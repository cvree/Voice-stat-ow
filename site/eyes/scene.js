// A full-screen fight with the Overwatch HUD in its usual places, and the glowing dot that shows where the eyes are.
import { zoneAt } from './gaze.js';
import { el, img, still } from './dom.js';
import { cut, face, mapArt } from '../room/art.js';

const KILLS = [['Tracer', 'Ana', 1], ['Reaper', 'Lúcio', 0], ['Genji', 'Zenyatta', 0], ['Kiriko', 'Sojourn', 1], ['Winston', 'Widowmaker', 1], ['Hanzo', 'Mercy', 0], ['Sojourn', 'Junkrat', 1], ['Cassidy', 'Tracer', 0]];
const FOES = ['Reaper', 'Genji', 'Hanzo', 'Cassidy', 'Widowmaker', 'Sombra'];
const LABEL = { middle: 'The fight', killfeed: 'Kill feed', objective: 'Objective', ult: 'Your ult', health: 'Health', abilities: 'Abilities' };
const W = 96, H = 54;

export function createScene(host, { map = "King's Row", hero = 'Tracer', film = null, small = false } = {}) {
  const box = el('div', `hud${small ? ' small' : ''}`), back = film || img(mapArt(map)); back.classList.add('ground');
  const foes = el('div', 'foes'), canvas = el('canvas', 'glow'), eye = el('div', 'eye', el('i'), el('b'));
  const zone = (id, ...inside) => { const z = el('div', `zone ${id}`, ...inside, el('span', 'tag', el('span', '', LABEL[id]))); z.dataset.zone = id; return z; };
  const feedList = el('div', 'kills'), dial = el('div', 'dial', el('b', '', '64')), flanks = el('div', 'flanks');
  const zones = {
    middle: zone('middle', el('i', 'cross')),
    killfeed: zone('killfeed', feedList),
    objective: zone('objective', el('i', 'us', '1'), el('div', 'point', el('b', '', 'A')), el('i', 'them', '0'), el('small', '', 'Capturing 64%')),
    ult: zone('ult', dial),
    health: zone('health', el('span', 'mug', img(face(hero))), el('div', 'hp', el('b', '', '150'), el('div', 'cells', ...Array.from({ length: 7 }, (_, i) => el('i', i > 5 ? 'gone' : ''))))),
    abilities: zone('abilities', el('i', 'skill', el('span', '', 'E')), el('i', 'skill', el('span', '', 'Shift')), el('div', 'ammo', el('b', '', '31'), el('small', '', '40')))
  };
  if (film) box.classList.add('film');
  box.append(back, foes, canvas, ...Object.values(zones), flanks, eye);
  host.append(box);
  eye.hidden = true;

  const g = canvas.getContext('2d'), heat = new Float32Array(W * H), low = el('canvas'), lg = (low.width = W, low.height = H, low.getContext('2d')), pixels = lg.createImageData(W, H);
  const trail = []; let trailOn = !small, heatOn = false, lit = null, litAt = 0, wants = null, wantsAt = 0, radius = .06, size = { w: 0, h: 0 }, gone = false, asleep = false, lastHeat = 0, kill = 0;
  const watch = new ResizeObserver(([e]) => { size = { w: e.contentRect.width, h: e.contentRect.height }; const d = Math.min(1.5, devicePixelRatio || 1); canvas.width = Math.max(1, size.w * d); canvas.height = Math.max(1, size.h * d); g.setTransform(d, 0, 0, d, 0, 0); ring(); });
  watch.observe(box);
  const ring = () => eye.style.setProperty('--r', `${Math.max(small ? 14 : 34, Math.min(size.w * .16, radius * size.w))}px`);

  // A zone must hold for a moment before it lights, and stay lit for a moment. That also keeps it far below three flashes a second.
  function light(id, now) {
    if (id !== wants) { wants = id; wantsAt = now; }
    if (wants === lit || now - wantsAt < 90 || now - litAt < 420) return;
    zones[lit]?.classList.remove('seen'); lit = wants; litAt = now; zones[lit]?.classList.add('seen');
  }
  function addHeat(x, y) {
    const cx = x * W, cy = y * H, r = 5;
    for (let j = Math.max(0, cy - r * 2 | 0); j < Math.min(H, cy + r * 2); j++) for (let i = Math.max(0, cx - r * 2 | 0); i < Math.min(W, cx + r * 2); i++) heat[j * W + i] += Math.exp(-((i - cx) ** 2 + (j - cy) ** 2) / (r * r));
  }
  function paintHeat() {
    let top = 0; for (const v of heat) if (v > top) top = v;
    for (let i = 0; i < heat.length; i++) { const v = top ? Math.min(1, heat[i] / top * 1.15) ** .6 : 0; pixels.data.set([255, 96 + 120 * v, 8 + 150 * v ** 4, v < .08 ? 0 : 230 * v], i * 4); }
    lg.putImageData(pixels, 0, 0);
  }
  function draw(now) {
    if (gone || asleep) return;
    requestAnimationFrame(draw);
    if (!size.w) return;
    g.clearRect(0, 0, size.w, size.h);
    if (heatOn) { if (now - lastHeat > 120) { paintHeat(); lastHeat = now; } g.imageSmoothingEnabled = true; g.drawImage(low, 0, 0, size.w, size.h); }
    if (!trailOn) return;
    while (trail.length && now - trail[0].t > 900) trail.shift();
    g.lineCap = 'round';
    for (let i = 1; i < trail.length; i++) {
      const a = trail[i - 1], b = trail[i], life = 1 - (now - b.t) / 900;
      if (b.t - a.t > 260 || life <= 0) continue;
      g.strokeStyle = `rgba(250,156,30,${life * .75})`; g.lineWidth = Math.max(2, size.w * .007 * life); g.beginPath(); g.moveTo(a.x * size.w, a.y * size.h); g.lineTo(b.x * size.w, b.y * size.h); g.stroke();
    }
  }
  requestAnimationFrame(draw);

  const api = {
    el: box, zones, dial,
    get lit() { return lit; },
    /** Where the eyes are, in fractions of this scene. Null: lost, the ring dims where it was. */
    look(p) {
      const now = performance.now();
      eye.classList.toggle('lost', !p);
      if (!p) { light(null, now); return null; }
      eye.hidden = false;
      const x = Math.min(1.02, Math.max(-.02, p.x)), y = Math.min(1.02, Math.max(-.02, p.y));
      eye.style.transform = `translate(${x * size.w}px,${y * size.h}px)`;
      trail.push({ x, y, t: now }); if (heatOn || small) addHeat(x, y);
      const id = zoneAt(p.x, p.y) || null; light(id, now); return id;
    },
    radius(v) { radius = v; ring(); },
    trail(on) { trailOn = on; trail.length = 0; }, heat(on) { heatOn = on; }, wipe() { heat.fill(0); trail.length = 0; },
    /** Draws a finished track as one heat map. */
    fill(track) { heat.fill(0); for (const p of track) if (p.ok !== false && p.x !== null) addHeat(p.x, p.y); },
    kill([by, on, ours] = KILLS[kill++ % KILLS.length], stay = 5200) {
      const row = el('div', `kill ${ours ? 'ours' : 'theirs'}`, el('span', '', img(face(by))), el('i'), el('span', '', img(face(on))));
      feedList.prepend(row); while (feedList.children.length > 4) feedList.lastChild.remove();
      if (stay) setTimeout(() => row.remove(), stay); return row;
    },
    ult(p) { dial.style.setProperty('--p', p); dial.firstChild.textContent = p >= 100 ? '' : Math.round(p); dial.classList.toggle('full', p >= 100); },
    flank(side, stay = 2600) { const f = el('div', `flank ${side}`, el('b', '', '!')); flanks.append(f); setTimeout(() => f.remove(), stay); return f; },
    foe(rnd = Math.random, onHit = null, spot = null) {
      const who = FOES[Math.floor(rnd() * FOES.length)], f = el(onHit ? 'button' : 'div', 'enemy', img(cut(who)));
      if (onHit) { f.type = 'button'; f.setAttribute('aria-label', `Shoot ${who}`); }
      f.style.left = `${spot?.x ?? 32 + rnd() * 36}%`; f.style.top = `${spot?.y ?? 34 + rnd() * 18}%`; foes.append(f);
      let over = false; const leave = hit => { if (over) return; over = true; f.classList.add(hit ? 'hit' : 'off'); setTimeout(() => f.remove(), 260); };
      if (onHit) f.addEventListener('pointerdown', () => { if (!over) { leave(true); onHit(); } });
      return () => leave(false);
    },
    sleep(on) { if (asleep && !on) requestAnimationFrame(draw); asleep = on; },
    calm() { feedList.replaceChildren(); flanks.replaceChildren(); foes.replaceChildren(); },
    close() { gone = true; watch.disconnect(); box.remove(); }
  };
  api.ult(64);
  return api;
}

/** A made-up eye, so the page shows what it does before anyone turns a camera on. */
export function pretend(scene) {
  const calm = still(), spots = { middle: [.5, .47], killfeed: [.87, .11], objective: [.5, .09], ult: [.5, .9], health: [.13, .89], abilities: [.87, .89] };
  let on = true, beat = 0, from = [.5, .5], to = [.5, .47], since = performance.now(), hold = 900, next = 0, pct = 64;
  const plan = ['middle', 'killfeed', 'middle', 'health', 'middle', 'ult', 'middle', 'objective', 'middle', 'killfeed', 'middle', 'abilities'];
  scene.kill(['Winston', 'Widowmaker', 1], 0); scene.kill(['Reaper', 'Lúcio', 0], 0); scene.foe(() => .25, null, { x: 58, y: 40 });
  function step() {
    if (!on) return;
    const now = performance.now(), age = now - since;
    if (age > hold) {
      const z = plan[next++ % plan.length]; from = to; to = [spots[z][0] + (Math.random() - .5) * .05, spots[z][1] + (Math.random() - .5) * .04]; since = now; hold = (z === 'middle' ? 900 : 620) + Math.random() * 700 + (calm ? 1400 : 0);
      if (plan[next % plan.length] === 'killfeed') scene.kill(undefined, 0);
      if (plan[next % plan.length] === 'ult') { pct = pct >= 100 ? 12 : Math.min(100, pct + 18); scene.ult(pct); }
    }
    const k = Math.min(1, (now - since) / 90), e = calm ? 1 : k * k * (3 - 2 * k), shake = calm ? 0 : .003;
    scene.look({ x: from[0] + (to[0] - from[0]) * e + (Math.random() - .5) * shake, y: from[1] + (to[1] - from[1]) * e + (Math.random() - .5) * shake });
  }
  beat = setInterval(step, 40);
  return { get on() { return on; }, toggle() { on = !on; return on; }, at: () => to, close() { clearInterval(beat); } };
}
