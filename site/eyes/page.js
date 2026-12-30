// The Eyes page: turn the webcam on, pop the dots, watch yourself look, practise, and record a map.
import { showWho } from '../player/share.js';
import { all, get, put, remove } from '../player/store.js';
import { check, looks, measures, predict, recentre, smoother, zoneAt, ZONES } from './gaze.js';
import { follow, runDots } from './calibrate.js';
import { arrows, createDev, drawFace } from './dev.js';
import { $, el, here, img, monitor, plate, still, wait } from './dom.js';
import { createEye } from './eye.js';
import { cameraError, cardToWidth, CHECK, DOTS, drillPlan, inchesToWidth, mouseSample, NINE, offBy, pack, QUICK, random, scoreDrill, seconds, SIZES, toView, unpack, WHY, at, KIND } from './kit.js';
import { createScene, pretend } from './scene.js';
import { film, vault } from './vault.js';
import { mapArt } from '../room/art.js';

showWho($('who'), 'eyes');
const lab = $('lab'), view = $('view'), eye = createEye();
let saved = { id: 'eyes', cmWidth: null }, scene = null, job = null, tidy = [], where = 'out', goal = 'live', filming = null;
// A map goes: setting up, filming, saving, then a second check. held() is while nothing else may touch the camera or the screen.
let starting = false, saving = false, waiting = null, popped = null, share = null;
const held = () => !!filming || saving;
const endShare = () => { share?.getTracks().forEach(t => { t.onended = null; t.stop(); }); share = null; };
get('settings', 'eyes').then(s => { if (s) saved = { ...s, ...saved, cmWidth: saved.cmWidth || s.cmWidth }; }).catch(() => {});
const say = text => { const p = $('sign'); p.dataset.on = eye.source; p.replaceChildren(el('i'), text); };
const keep = change => put('settings', Object.assign(saved, change)).catch(() => {});
// A point on the screen, as a point in the scene. On a computer the scene fills the page, so they are the same.
const pointIn = row => { if (row.x === null) return null; const p = toView(row, here()), b = scene?.el.getBoundingClientRect(); return b?.width ? { x: (p.x * innerWidth - b.left) / b.width, y: (p.y * innerHeight - b.top) / b.height } : p; };
const spot = row => { const p = pointIn(row); return p && zoneAt(p.x, p.y) || null; };
const aspect = () => { const e = here(); return e.sw / e.sh; };
// Half the width is a guess for a 24 inch monitor, used only until the player sets the real size.
const cm = () => saved.cmWidth || inchesToWidth(24);

/* ---------- Moving between screens ---------- */
function clear() { job?.abort(new DOMException('left', 'AbortError')); job = new AbortController(); for (const f of tidy.splice(0)) f(); scene?.close(); scene = null; view.replaceChildren(); lab.classList.remove('idle'); return job.signal; }
function screen(name, ...inside) { const signal = clear(); where = name; lab.dataset.at = name; view.append(el('div', `pane ${name}`, ...inside)); view.querySelector('h2')?.setAttribute('tabindex', '-1'); view.querySelector('h2')?.focus({ preventScroll: true }); return signal; }
function enter() { if (!lab.hidden) return; lab.hidden = false; $('outside').inert = true; document.documentElement.classList.add('in-lab'); demo?.stop(); }
async function leave() {
  if (filming) return stopMap();
  if (saving) return; // a second press must not skip the check after the map
  waiting = null; clear(); endShare(); eye.end(); dev.toggle(false); dev.forget(); where = 'out';
  if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
  $('outside').inert = false; lab.hidden = true; document.documentElement.classList.remove('in-lab'); demo?.play(); $('start').focus(); history();
}
const full = async () => { if (!document.fullscreenElement) await lab.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {}); };
const quiet = work => work.catch(e => { if (e?.name !== 'AbortError') { console.error(e); trouble(e); } });

/* ---------- Camera ---------- */
async function useCamera(next = goal) {
  if (held()) return;
  waiting = null; goal = next; enter();
  screen('ask', img('../assets/art/cut/widow.webp', 'who'), el('div', 'card', el('h2', '', 'Say yes to ', el('span', '', 'the camera')), el('p', '', 'Your browser is asking now. The picture stays on this computer.')));
  say('Asking');
  try { await eye.camera({ onLost: lost, onError: broken, onSeen() { say('Camera on'); view.querySelector('h2').replaceChildren('Waking up ', el('span', '', 'your eyes')); view.querySelector('.card p').textContent = 'The first time takes a few seconds.'; } }); }
  catch (e) { if (e.name === 'Stopped') return; if (!cameraKnown(e)) console.error(e); eye.end(); return trouble(e); }
  say('Camera on'); dev.forget(); setup();
}
const cameraKnown = e => ['NotAllowedError', 'NotFoundError', 'NotReadableError', 'Unsupported', 'OverconstrainedError'].includes(e.name);
/** The webcam went away. A map that is being filmed ends there and keeps what it has. */
function lost() {
  if (filming) { stopMap(); return; }
  if (saving) return; // stopMap looks at the camera when the film is safe
  if (waiting) { const f = waiting; waiting = null; digest(f.about, null); return; }
  trouble({ name: 'NotFoundError' });
}
/** The part that reads the face stopped. The camera is fine, so a new reader is enough. */
function broken() {
  if (held()) return;
  say('Camera on, not reading');
  screen('trouble', img('../assets/art/cut/widow.webp', 'who'), el('div', 'card', el('h2', '', 'The eye reader ', el('span', '', 'stopped')), el('p', '', 'Your camera is still on. Start the reader again, or press Stop.'), plate('go', 'Start it again', async e => {
    const b = e.currentTarget; b.disabled = true; b.firstChild.textContent = 'Starting';
    try { await eye.restart(); } catch (x) { if (x.name === 'Stopped') return; console.error(x); eye.end(); return trouble(x); }
    say('Camera on'); waiting ? askAgain(waiting) : setup();
  })));
}
function trouble(error) {
  if (where === 'out') return;
  const m = cameraError(error); say(eye.source === 'camera' ? 'Camera on' : 'Camera off');
  screen('trouble', img('../assets/art/cut/widow.webp', 'who'), el('div', 'card', el('h2', '', m.title), el('p', '', m.text), el('div', 'row', plate('go', 'Try again', () => useCamera()), plate('plain', 'Try it with the mouse', () => useMouse()))));
}
/** The test eye starts ready to go, because there is nothing to set up. */
function useMouse(next) {
  if (held()) return;
  waiting = null; enter(); clear(); eye.mouse(); say('Mouse test eye'); dev.forget();
  eye.learn(DOTS.flatMap((p, dot) => Array.from({ length: 8 }, (_, i) => ({ ...p, dot, features: mouseSample(p, 1000 + dot * 400 + i * 30).features })))); eye.test(CHECK.map(p => ({ samples: Array.from({ length: 8 }, (_, i) => ({ ...p, features: mouseSample(p, 1000 + i * 30).features })) })), aspect());
  next === 'drill' ? drill() : live();
}
function useReplay(file) { if (held()) return; waiting = null; enter(); clear(); eye.replay(file); eye.use(file.model || null, file.check); if (file.learn?.length) eye.relearn(file.learn, file.checks || []); say('Saved session'); live(); }

/* ---------- 1. Sit right ---------- */
function setup() {
  const picture = el('canvas'); picture.width = 960; picture.height = 540; picture.setAttribute('role', 'img'); picture.setAttribute('aria-label', 'You, seen by the webcam');
  const names = { face: 'Face', light: 'Light', far: 'Distance', calm: 'Steady' }, lamp = Object.fromEntries(Object.entries(names).map(([k, n]) => [k, el('li', '', el('span', '', n))]));
  const tip = el('h2', '', 'Looking for you'), recent = saved.model && Date.now() - Date.parse(saved.at) < 14 * 864e5 && saved.screen === monitor();
  const on = plate('go', recent ? 'Quick check' : 'Next', () => recent ? calibrate('quick') : size()); on.disabled = true;
  screen('setup', el('div', 'mirror', picture, el('i', 'oval')), el('div', 'card', tip, el('ul', 'lamps', ...Object.values(lamp)), el('div', 'row', on, recent && plate('plain', 'New dots', () => size()))));
  let last = null, seen = [], nose = [];
  tidy.push(eye.on(r => { last = r; const now = performance.now(); seen.push([now, r.ok || r.why === 'blink', r.why]); seen = seen.filter(x => now - x[0] < 1200); if (r.s.eyes) { nose.push([now, (r.s.eyes.left.x + r.s.eyes.right.x) / 2, (r.s.eyes.left.y + r.s.eyes.right.y) / 2]); nose = nose.filter(x => now - x[0] < 1500); } drawFace(picture, eye, { ...r, raw: null }, { mesh: true, iris: true, rays: false }); }));
  const set = (k, good) => { lamp[k].className = good ? 'good' : ''; return good; }, spread = i => nose.length ? Math.max(...nose.map(n => n[i])) - Math.min(...nose.map(n => n[i])) : 1;
  const watch = setInterval(() => {
    const share = seen.length ? seen.filter(s => s[1]).length / seen.length : 0, why = seen.filter(s => !s[1]).at(-1)?.[2], d = last?.s.head?.distance;
    const face = set('face', share > .6 && !['no-face', 'two-faces', 'turned-away'].includes(why) || share > .85), light = set('light', !!last && why !== 'too-dark' && last.s.light > .16), far = set('far', face && why !== 'too-far' && !(d < 38)), calm = set('calm', face && spread(1) < .05 && spread(2) < .06);
    tip.textContent = !last ? 'Looking for you' : !light ? 'Turn a light on' : !face ? WHY[why] || 'Get your face in the picture' : !far ? d < 38 ? 'Sit back a bit' : 'Move closer' : !calm ? 'Now hold still' : 'You look good';
    on.disabled = !(face && light);
  }, 250);
  tidy.push(() => clearInterval(watch));
}

/* ---------- 2. How big is the screen ---------- */
function size() {
  const card = el('div', 'bank', el('i'), el('b', '', 'Any bank card')), range = el('input'), e = here(); range.type = 'range'; range.min = 120; range.max = Math.min(760, innerWidth - 50); range.step = 1; range.id = 'card';
  range.value = saved.cmWidth ? 8.56 * e.sw / saved.cmWidth : 8.56 * e.sw / inchesToWidth(24);
  const out = el('p', 'told'), chips = el('div', 'chips'); let width = 0;
  const show = () => { out.textContent = `Your screen is ${Math.round(width)} cm wide.`; for (const b of chips.children) b.setAttribute('aria-pressed', Math.abs(b.dataset.w - width) < .4); };
  const drag = () => { card.style.width = `${range.value}px`; width = cardToWidth(+range.value, e.sw); show(); };
  for (const inch of SIZES) { const b = plate('chip', `${inch}"`, () => { width = +b.dataset.w; range.value = 8.56 * e.sw / width; card.style.width = `${range.value}px`; show(); }); b.dataset.w = inchesToWidth(inch, e.sw, e.sh); chips.append(b); }
  range.addEventListener('input', drag);
  const label = el('label', 'slide', el('span', '', 'Drag until the card fits'), range);
  screen('size', el('div', 'table', card), el('div', 'card', el('h2', '', 'Hold a bank card ', el('span', '', 'to the screen')), label, el('p', 'or', 'Or pick your screen size'), chips, out, plate('go', 'Next', () => { keep({ cmWidth: width }); calibrate('all'); })));
  drag();
}

/* ---------- 3. Pop the dots ---------- */
function calibrate(mode) {
  const quick = mode === 'quick';
  screen('ready', img('../assets/art/cut/tracer.webp', 'who'), el('div', 'card', el('h2', '', quick ? 'Ten quick ' : 'Pop the ', el('span', '', 'dots')), el('p', '', eye.source === 'mouse' ? 'Move the mouse to each dot and hold it there.' : 'Look at each dot until it bursts. Move only your eyes.'), eye.source === 'camera' && el('p', 'told', 'Do this on the monitor you play on.'), plate('go', 'Go', () => quiet(dots(quick)))));
}
async function dots(quick) {
  await full(); const signal = screen('dots'), pane = view.firstChild;
  await wait(500, signal);
  if (quick) { eye.use(saved.model); const d = await runDots(pane, eye, QUICK, { signal }); eye.model = recentre(saved.model, d.flatMap(x => x.samples)); }
  else {
    const d = await runDots(pane, eye, still() ? [...DOTS, ...QUICK.slice(1)] : DOTS, { signal }), moving = await follow(pane, eye, { signal });
    eye.cal.aspect = aspect(); eye.learn([...d.flatMap(x => x.samples), ...moving]);
  }
  const note = el('p', 'flash', el('span', '', 'Now the check')); pane.append(note); await wait(1100, signal); note.remove();
  const c = await runDots(pane, eye, CHECK, { signal, tone: 'test' });
  const result = eye.test(c, aspect()); popped = monitor();
  if (eye.source === 'camera' && result.pass) keep({ model: eye.model, check: result, at: new Date().toISOString(), screen: popped });
  verdict(result);
}
/** Where the check points were and where the eyes seemed to land. */
function proof(result) {
  const c = el('canvas', 'proof'); c.width = 960; c.height = Math.round(960 / aspect()); const g = c.getContext('2d'); c.setAttribute('role', 'img'); c.setAttribute('aria-label', `${result.points.length} check points and where your eyes landed. ${offBy(result.mean, cm())}.`);
  const back = img(mapArt("King's Row")); const paint = () => { g.drawImage(back, 0, 0, c.width, c.height); g.fillStyle = 'rgba(8,17,34,.62)'; g.fillRect(0, 0, c.width, c.height); g.strokeStyle = 'rgba(255,255,255,.45)'; g.lineWidth = 2; for (const z of ZONES) g.strokeRect(z.x0 * c.width, z.y0 * c.height, (z.x1 - z.x0) * c.width, (z.y1 - z.y0) * c.height); arrows(g, c.width, c.height, result.points, '#fa9c1e', 2.6); };
  back.addEventListener('load', paint, { once: true }); if (back.complete) paint(); return c;
}
function verdict(result) {
  const ok = result.pass;
  screen('verdict', proof(result), el('div', 'card', el('p', `kicker ${ok ? 'good' : 'bad'}`, ok ? 'It works' : 'Not good enough'), el('h2', '', offBy(result.mean, cm())), el('p', '', ok ? 'White is where the dot was. Orange is where I thought you looked.' : 'That is too far to trust. A brighter room and a still head help most.'),
    el('div', 'row', ok ? plate('go', goal === 'map' ? 'Record a map' : 'See it live', () => goal === 'map' ? mapIntro() : live()) : plate('go', 'Try again', () => calibrate('all')), ok ? plate('plain', 'Try again', () => calibrate('all')) : plate('plain', 'Look anyway', () => live()))));
}

/* ---------- 4. View on screen ---------- */
function stage(options) {
  scene = createScene(view.firstChild, options); scene.radius(Math.max(.028, eye.cal.result?.mean || .06));
  tidy.push(eye.on(row => { if (scene) { const p = row.ok ? pointIn(row) : null; if (p || row.why !== 'blink') scene.look(p); } })); return scene;
}
function live() {
  if (!eye.model && eye.source !== 'replay') return calibrate('all');
  goal = 'live'; const signal = screen('live'), s = stage(), rnd = Math.random;
  const flip = (name, on, act) => { const b = plate('plain', name, () => { on = !on; b.setAttribute('aria-pressed', on); act(on); }); b.setAttribute('aria-pressed', on); return b; };
  const dock = el('div', 'dock', flip('Trail', true, s.trail), flip('Heat map', false, on => { s.wipe(); s.heat(on); }), plate('plain', 'Re-centre', () => quiet(again())), plate('plain', 'New dots', () => eye.source === 'replay' ? null : eye.source === 'camera' && !saved.cmWidth ? size() : calibrate('all')), plate('go', 'Practise', () => { drill(); }), plate('plain', 'Record a map', () => mapIntro()));
  if (eye.source === 'replay') for (const i of [2, 3, 4, 5]) dock.children[i].disabled = true;
  view.firstChild.append(dock);
  // The buttons step aside while you look around. Any move of the mouse brings them back.
  let hush = 0; const wake = () => { lab.classList.remove('idle'); clearTimeout(hush); if (eye.source !== 'mouse') hush = setTimeout(() => { if (!dock.matches(':focus-within,:hover')) lab.classList.add('idle'); }, 4000); };
  addEventListener('pointermove', wake); addEventListener('keydown', wake); wake(); tidy.push(() => { clearTimeout(hush); removeEventListener('pointermove', wake); removeEventListener('keydown', wake); });
  quiet((async () => { let p = 40, drop = null; for (let i = 0; ; i++) { if (i % 2 === 0) s.kill(); p = p >= 100 ? 5 : Math.min(100, p + 7 + rnd() * 6); s.ult(p); drop?.(); drop = i % 4 === 3 ? null : s.foe(rnd); await wait(2600 + rnd() * 900, signal); } })());
}
/** Five dots move the whole picture back into place after the player has shifted in the chair. */
async function again() {
  const signal = screen('dots'), d = await runDots(view.firstChild, eye, QUICK, { signal });
  eye.model = recentre(eye.model, d.flatMap(x => x.samples)); live();
}

/* ---------- 5. Practice ---------- */
function drill() {
  if (!eye.model) return calibrate('all');
  screen('ready', img('../assets/art/cut/lucio.webp', 'who'), el('div', 'card', el('h2', '', 'Catch ', el('span', '', 'nine things')), el('p', '', 'Shoot whoever pops up. Kills, ults and flanks will show around the edge. Look at each one fast.'), el('div', 'row', plate('go', 'Fight', () => quiet(fight())), plate('plain', 'Back', () => live()))));
}
async function fight() {
  await full(); const signal = screen('live drill'), s = stage(); s.trail(false);
  const seed = Date.now() % 1e9, plan = drillPlan(seed), rnd = random(seed + 1), track = []; let shots = 0, foes = 0, drop = null, nextFoe = 700;
  for (let n = 3; n; n--) { const c = el('p', 'flash', el('span', '', String(n))); view.firstChild.append(c); await wait(700, signal); c.remove(); }
  const from = performance.now(), todo = [...plan.events]; let ult = 30; s.ult(ult);
  tidy.push(eye.on(row => { const p = row.ok ? pointIn(row) : null; track.push({ t: row.t - from, x: p?.x, y: p?.y, ok: !!p }); }));
  while (performance.now() - from < plan.length) {
    const t = performance.now() - from;
    if (todo.length && t >= todo[0].at) { const e = todo.shift(); if (e.kind === 'killfeed') s.kill(undefined, 3000); else if (e.kind === 'ult') { s.ult(100); setTimeout(() => s.ult(ult = 8), 2700); } else s.flank(e.kind); }
    if (t > nextFoe) { drop?.(); if (t < plan.length - 1500) { foes++; drop = s.foe(rnd, () => shots++); } nextFoe = t + 1700 + rnd() * 900; }
    if (!s.dial.classList.contains('full') && ult < 92) s.ult(ult += .05);
    await wait(30, signal);
  }
  const r = scoreDrill(plan, track, { margin: Math.min(.05, Math.max(.02, (eye.cal.result?.mean || .03) * .7)) });
  if (r.counts) { const old = await get('settings', 'eyes-drills').catch(() => null), runs = [...(old?.runs || []), { at: new Date().toISOString(), hit: r.hit, n: r.n, ms: r.ms, kinds: r.kinds, source: eye.source, off: eye.cal.result?.mean ?? null }].slice(-60); await put('settings', { id: 'eyes-drills', runs }).catch(() => {}); r.before = runs.filter(x => x.source === eye.source).at(-2); }
  score(r, shots, foes);
}
function score(r, shots, foes) {
  const pips = el('div', 'nine', ...r.events.map(e => { const b = el('i', e.hit ? 'hit' : ''); b.title = KIND[e.kind].title; return b; }));
  const rows = el('ul', 'by', ...Object.entries(r.kinds).map(([name, k]) => el('li', '', el('span', '', name), el('b', '', String(k.hit), el('small', '', ` of ${k.n}`)))));
  screen('score', img('../assets/art/cut/lucio.webp', 'who'), el('div', 'card', el('p', 'kicker', 'Practice, not a real match'),
    ...(r.counts ? [el('h2', 'big', String(r.hit), el('small', '', ` of ${r.n}`)), pips, rows, el('p', '', r.ms === null ? r.hit ? 'You were already looking there each time.' : 'None this time. Glance at the edges between shots.' : `Your eyes got there in ${seconds(r.ms)}.${r.before ? ` Last time you caught ${r.before.hit} of ${r.before.n}.` : ''}`), el('p', 'told', `You also hit ${shots} of ${foes} enemies.`)]
      : [el('h2', '', 'I lost your eyes'), el('p', '', 'I could not see them for a third of the fight, so this one does not count.')]),
    el('div', 'row', plate('go', 'Again', () => quiet(fight())), plate('plain', 'Done', () => live()))));
}

/* ---------- 7. Record a map ---------- */
let withGame = false;
function mapIntro() {
  if (eye.source !== 'camera') { screen('ready', img('../assets/art/cut/sojourn.webp', 'who'), el('div', 'card', el('h2', '', 'This one needs ', el('span', '', 'the webcam')), el('p', '', 'A mouse can\'t play Overwatch and be your eyes at the same time.'), el('div', 'row', plate('go', 'Turn on my eyes', () => useCamera('map')), plate('plain', 'Back', () => eye.source === 'none' ? leave() : live())))); return; }
  if (held()) return;
  goal = 'map'; if (!eye.cal.result?.pass && !eye.model) return calibrate('all');
  const box = el('input'); box.type = 'checkbox'; box.checked = withGame; box.addEventListener('change', () => { withGame = box.checked; });
  screen('ready map', img('../assets/art/cut/sojourn.webp', 'who'), el('div', 'card', el('h2', '', 'Record ', el('span', '', 'a map')), el('ol', 'todo', el('li', '', 'Put this window on the monitor you play on. Pop nine dots.'), el('li', '', 'Play. Nothing shows or beeps.'), el('li', '', 'Come back and pop nine more.')),
    navigator.mediaDevices.getDisplayMedia && el('label', 'tick', box, el('span', '', 'Film my game too, so I can watch my eyes on it')), el('p', 'told', 'Filming uses some of your computer\'s power. Nobody has tried it beside Overwatch yet, so try it in a custom game first.'), el('div', 'row', plate('go', 'Start', () => quiet(startMap())), plate('plain', 'Back', () => live()))));
}
async function startMap() {
  if (starting || held()) return;
  // Taken before the picker opens, so a Stop while it is up is noticed.
  let signal = job.signal, cam = null, play = null, id = null, broke = false; starting = true;
  const carry = () => { signal.throwIfAborted(); if (broke) throw new Error('The film stopped.'); if (eye.source !== 'camera') throw new DOMException('no camera', 'AbortError'); };
  try {
    if (withGame) {
      let got = null;
      try { got = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 30 }, width: { max: 1280 } }, audio: false }); } catch { carry(); withGame = false; starting = false; return mapIntro(); }
      share = got; carry();
    }
    await full(); carry(); signal = screen('dots');
    if (popped && popped !== monitor()) { endShare(); return refuse('This is another monitor', 'The dots were popped on a different screen. Pop them again on the one you play on.', () => calibrate('all'), 'New dots'); }
    await wait(500, signal);
    const nine = await runDots(view.firstChild, eye, NINE, { signal }), model = recentre(eye.model, nine.slice(1, 5).flatMap(d => d.samples));
    // Four dots move the picture into place. The other five, which it has not used, say if it is good enough.
    const before = check(model, [nine[0], ...nine.slice(5)].flatMap(d => d.samples), { aspect: aspect() });
    if (!before.pass) { endShare(); eye.model = model; eye.cal.result = before; return refuse('Not recording yet', `${offBy(before.mean, cm())}. Pop all the dots again first.`, () => calibrate('all'), 'New dots'); }
    for (const m of await vault.list()) if (!m.cam) await vault.drop(m.id); // old game film goes, so it never piles up. An unread map stays.
    carry();
    id = `map-${Date.now()}`; const about = { id, at: new Date().toISOString(), model, before: slim(before), aspect: aspect(), cam: null, game: null, gap: 0 };
    eye.pause(true);
    cam = film(eye.stream, { id, kind: 'cam', bits: 1_800_000, onFail() { broke = true; if (filming) { filming.failed = true; stopMap(); } } });
    const camAt = await cam.started; carry();
    if (share) {
      // The player may have ended the share meanwhile. The map is still worth filming without it.
      if (share.getVideoTracks()[0]?.readyState !== 'live') endShare();
      else { play = film(share, { id, kind: 'game', bits: 3_000_000, onFail: endShare }); about.gap = await play.started - camAt; about.game = play.type; carry(); if (share) share.getVideoTracks()[0].onended = () => { play.stop().catch(() => {}); }; }
    }
    about.cam = cam.type; await vault.note(id, about); carry();
    filming = { id, about, cam, play, model, from: performance.now() };
    dev.toggle(false); $('dev').disabled = true;
    screen('playing', img('../assets/art/cut/hanzo.webp', 'who'), el('div', 'card', el('h2', '', 'Go play'), el('p', '', 'I am filming your eyes and saying nothing. Come back here when the map ends.'), plate('go', 'Map over', stopMap)));
    document.title = 'Filming: Voice Stat'; say('Camera on, filming'); navigator.storage?.persist?.().catch(() => {});
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  } catch (e) {
    endShare(); await Promise.allSettled([cam?.stop(), play?.stop()]); if (id) await vault.drop(id).catch(() => {});
    if (eye.source === 'camera') eye.pause(false);
    if (broke && !signal.aborted) return refuse('The map was not saved', 'The browser could not film. This computer may be out of room.', () => mapIntro(), 'Try again');
    throw e;
  } finally { starting = false; }
}
const slim = ({ mean, worst, pass }) => ({ mean, worst, pass });
function refuse(title, text, act, name) { screen('trouble', img('../assets/art/cut/sojourn.webp', 'who'), el('div', 'card', el('h2', '', title), el('p', '', text), el('div', 'row', plate('go', name, act), plate('plain', 'Leave', () => leave())))); }
async function stopMap() {
  const f = filming; if (!f) return; filming = null; saving = true; document.title = 'Eyes: Voice Stat';
  f.about.minutes = (performance.now() - f.from) / 60000;
  screen('trouble', el('div', 'card', el('h2', '', 'Saving the map')));
  let whole = true;
  try {
    await Promise.all([f.cam.stop().catch(() => { whole = false; }), f.play?.stop().catch(() => {})]); endShare();
    if (f.failed) whole = false;
    if (whole) await vault.note(f.id, f.about).catch(() => {}); // only the length is new, so the map stands without it
    else await vault.drop(f.id).catch(() => {});
  } finally { endShare(); saving = false; $('dev').disabled = false; }
  const seeing = eye.source === 'camera'; if (seeing) say('Camera on');
  if (!whole) { refuse('The map was not saved', 'This computer ran out of room or the browser stopped the film. It has been deleted.', () => mapIntro(), 'Try again'); if (seeing) eye.pause(false); return; }
  if (!seeing) return digest(f.about, null); // the camera was unplugged, so there is no second check
  askAgain(f); eye.pause(false); // after the screen, so a reader that fails to wake can say so
}
function askAgain(f) {
  waiting = f;
  screen('ready', img('../assets/art/cut/sojourn.webp', 'who'), el('div', 'card', el('h2', '', 'Nine ', el('span', '', 'more dots')), el('p', '', 'This tells me if the numbers held all map.'), el('div', 'row', plate('go', 'Go', () => quiet(secondCheck(f))), plate('plain', 'Throw the map away', async () => { waiting = null; await vault.drop(f.id); leave(); }))));
}
async function secondCheck(f) {
  await full(); const signal = screen('dots'); await wait(500, signal);
  const nine = await runDots(view.firstChild, eye, NINE, { signal }), after = check(f.model, nine.flatMap(d => d.samples), { aspect: f.about.aspect });
  waiting = null; eye.end(); say('Camera off');
  if (!after.pass) { await vault.drop(f.id); return refuse('That map does not count', `${offBy(after.mean, cm())} by the end, so I threw it out. You probably moved in your chair.`, () => useCamera('map'), 'Record again'); }
  await digest(f.about, slim(after));
}
/** Watches the film, keeps the numbers, deletes the film. */
async function digest(about, after) {
  const bar = el('progress'); bar.max = 1; bar.value = 0; const told = el('p', 'told', 'Keep this tab in view. It waits when you switch away.');
  const signal = screen('digest', img('../assets/art/cut/widow.webp', 'who'), el('div', 'card', el('h2', '', 'Watching ', el('span', '', 'your eyes')), bar, told, plate('plain', 'Stop and delete it', async () => { clear(); await vault.drop(about.id); leave(); })));
  bar.setAttribute('aria-label', 'Progress'); say('Camera off');
  let record;
  try {
    const { analyse } = await import('./engine.js'), blob = await vault.film(about.id, 'cam', about.cam);
    const samples = blob ? await analyse(blob, { startedAt: 0, signal, onProgress: p => { bar.value = p; } }) : [];
    signal.throwIfAborted();
    const smooth = smoother(), track = samples.map(s => { const p = s.ok && s.features?.length ? predict(about.model, s.features) : null, q = p && smooth(s.t, p.x, p.y); return q ? { t: s.t, x: q.x, y: q.y, ok: true } : { t: s.t, x: null, y: null, ok: false }; });
    const seen = track.length ? track.filter(p => p.ok).length / track.length : 0;
    if (seen < .5) { await vault.drop(about.id); return refuse('I could not see your eyes', 'They were out of view for most of the map, so it does not count.', () => useCamera('map'), 'Record again'); }
    record = { id: about.id, at: about.at, minutes: about.minutes ?? track.at(-1).t / 60000, check: about.before, after, measures: measures(track, {}), track: pack(track), seen, game: about.game ? { type: about.game, gap: about.gap } : null };
    // The film goes only once the map is safely kept. Without that, a full disk would lose both.
    await put('eyes', record);
  } catch (e) {
    if (e?.name === 'AbortError') return;
    console.error(e); return refuse('That did not work', 'Your map is not lost. The film is still on this computer, so you can try again now or later.', () => digest(about, after), 'Try again');
  }
  await vault.drop(about.id, about.game ? 'cam' : undefined).catch(() => {});
  if (!signal.aborted) await replay(record);
}

/* ---------- Replay ---------- */
async function replay(record) {
  enter(); if (eye.source === 'none') say('Camera off');
  const track = unpack(record.track), length = track.at(-1)?.t || 0, blob = record.game ? await vault.film(record.id, 'game', record.game.type).catch(() => null) : null;
  let video = null, url = null; if (blob) { url = URL.createObjectURL(blob); video = el('video'); video.muted = true; video.playsInline = true; video.preload = 'auto'; video.src = url; }
  const frame = el('div', 'screen'), seek = el('input'), play = plate('go', 'Play'), clock = el('output', 'clock'), speeds = el('div', 'chips'), heat = plate('chip', 'Heat map');
  seek.type = 'range'; seek.min = 0; seek.max = length; seek.step = 100; seek.value = 0; seek.setAttribute('aria-label', 'Time in the map');
  const m = record.measures || {}, share = m.share || {}, counts = {}; for (const l of looks(track)) counts[l.zone] = (counts[l.zone] || 0) + 1;
  const feed = counts.killfeed || 0, per = feed / Math.max(.2, record.minutes), away = m.away?.longestMs;
  const fact = (big, small, text) => el('li', '', el('b', '', big, small && el('small', '', small)), el('span', '', text)), pc = v => `${Math.round((v || 0) * 100)}%`;
  screen('replay', el('div', 'watch', frame, el('div', 'reel', play, seek, clock), el('div', 'chips', speeds, heat)), el('div', 'card', el('h2', '', 'Where your ', el('span', '', 'eyes went')),
    el('ul', 'found', m.hudChecks?.n > 0 && fact(String(m.hudChecks.hit), ` of ${m.hudChecks.n}`, 'Checked the HUD every 20 seconds'), fact(per < 10 ? per.toFixed(1) : String(Math.round(per)), ' a minute', 'Kill feed checks'), fact(pc(share.middle), '', 'Of the time on the fight'), Number.isFinite(away) && fact(seconds(away), '', 'Longest time without the fight')),
    el('p', 'told', `${offBy(record.check.mean, cm())} before the map${record.after ? `, ${offBy(record.after.mean, cm()).replace('Off by ', '')} after` : '. There was no second check, so trust this less'}.`),
    el('div', 'row', plate('plain', 'Done', () => leave()), blob && plate('plain', `Delete the game film (${Math.max(1, Math.round(blob.size / 1e6))} MB)`, async () => { await vault.drop(record.id); await put('eyes', Object.assign(record, { game: null })); replay(record); }))));
  scene = createScene(frame, { film: video }); scene.radius(Math.max(.028, record.check.mean)); const s = scene;
  if (url) tidy.push(() => URL.revokeObjectURL(url));
  let t = 0, on = false, speed = 1, before = 0, raf = 0;
  const mmss = v => `${Math.floor(v / 60000)}:${String(Math.floor(v / 1000) % 60).padStart(2, '0')}`, label = () => { play.firstChild.textContent = on ? 'Pause' : 'Play'; };
  const draw = () => { const p = at(track, t); s.look(p?.ok ? p : null); clock.textContent = `${mmss(t)} / ${mmss(length)}`; seek.value = t; seek.setAttribute('aria-valuetext', mmss(t)); };
  const sync = hard => { if (!video) return; const v = Math.max(0, (t - (record.game?.gap || 0)) / 1000); if (hard || Math.abs(video.currentTime - v) > .4) video.currentTime = v; };
  const tick = now => { if (!on) return; t = Math.min(length, t + Math.min(200, now - before) * speed); before = now; sync(); draw(); if (t >= length) stop(); else raf = requestAnimationFrame(tick); };
  const stop = () => { on = false; cancelAnimationFrame(raf); video?.pause(); label(); };
  play.addEventListener('click', () => { if (on) return stop(); if (t >= length) t = 0; on = true; before = performance.now(); if (video) { video.playbackRate = speed; video.play().catch(() => {}); } sync(true); label(); raf = requestAnimationFrame(tick); });
  seek.addEventListener('input', () => { t = +seek.value; s.wipe(); if (heatOn) s.fill(track); sync(true); draw(); });
  for (const x of [1, 4, 8]) { const b = plate('chip', `${x}×`, () => { speed = x; if (video) video.playbackRate = x; for (const c of speeds.children) c.setAttribute('aria-pressed', c === b); }); b.setAttribute('aria-pressed', x === 1); b.setAttribute('aria-label', `Speed ${x}`); speeds.append(b); }
  let heatOn = false; heat.setAttribute('aria-pressed', 'false'); heat.addEventListener('click', () => { heatOn = !heatOn; heat.setAttribute('aria-pressed', heatOn); s.wipe(); if (heatOn) s.fill(track); s.heat(heatOn); });
  tidy.push(stop); draw();
}

/* ---------- Dev tools ---------- */
async function zoneTest() {
  if (held()) throw new DOMException('filming', 'AbortError');
  if (!scene || where !== 'live') live();
  const signal = job.signal, s = scene, out = {};
  for (const z of ZONES) {
    const n = s.zones[z.id]; n?.classList.add('ask'); const got = [], off = eye.on(r => { if (r.ok) got.push([r.t, spot(r) === z.id]); }), from = performance.now();
    try { await wait(eye.source === 'mouse' ? 2600 : 1900, signal); } finally { off(); n?.classList.remove('ask'); }
    const kept = got.filter(g => g[0] - from > (eye.source === 'mouse' ? 1500 : 800)); out[z.id] = { n: kept.length, hit: kept.filter(g => g[1]).length };
  }
  return out;
}
const dev = createDev(lab, { eye, locked: held, zone: spot, zoneTest, useCamera: () => useCamera('live'), useMouse: () => useMouse(), replay: useReplay, devButton: $('dev'), devChanged(on) { $('dev').setAttribute('aria-pressed', on); }, fitted() { if (scene && where.startsWith('live')) scene.radius(Math.max(.028, eye.cal.result?.mean || .06)); } });
function devTools() { if (held()) return; if (lab.hidden) useMouse(); dev.toggle(); }

/* ---------- What is saved ---------- */
async function history() {
  const box = $('saved'); box.replaceChildren();
  let maps = [], runs = [], cut = [];
  try { maps = (await all('eyes')).sort((a, b) => b.at.localeCompare(a.at)); runs = (await get('settings', 'eyes-drills'))?.runs || []; } catch { /* a private window may keep nothing */ }
  try { cut = (await vault.list()).filter(m => !maps.some(r => r.id === m.id)); } catch { /* no storage, nothing left over */ }
  if (held()) cut = [];
  // A film whose map is already saved is only left when the page closed in between. It has no more use.
  try { for (const m of await vault.list()) { const r = maps.find(x => x.id === m.id); if (r && m.cam) await vault.drop(m.id, r.game ? 'cam' : undefined); } } catch { /* next visit */ }
  const day = iso => new Date(iso).toLocaleDateString('en', { day: 'numeric', month: 'short' });
  $('left-over').replaceChildren(...cut.map(m => { const can = m.about?.model && m.cam, row = el('div', 'cut', el('p', '', el('b', '', 'A map was cut off'), can ? 'The film is still on this computer. I can read it or delete it.' : 'Pieces of film are still on this computer.')); row.append(el('div', 'row', can && plate('go', 'Read it', () => { enter(); quiet(digest(m.about, null)); }), plate('plain', 'Delete it', async () => { await vault.drop(m.id); history(); }))); return row; }));
  const real = runs.filter(r => r.source === 'camera'), shown = real.length ? real : runs;
  if (shown.length) { const r = shown.at(-1); box.append(el('article', 'run', el('h3', '', 'Practice fight'), el('p', 'big', String(r.hit), el('small', '', ` of ${r.n}`)), el('p', '', `${r.ms ? `Eyes there in ${seconds(r.ms)}. ` : ''}${r.source === 'mouse' ? 'With the mouse.' : 'Not a real match.'}`), el('div', 'last', ...shown.slice(-10).map(x => { const i = el('i'); i.style.setProperty('--h', x.hit / x.n); return i; })))); }
  for (const r of maps.slice(0, 6)) box.append(el('article', 'map', el('h3', '', `Map, ${day(r.at)}`), el('p', '', `${Math.max(1, Math.round(r.minutes))} min. ${offBy(r.check.mean, cm())}.`), el('div', 'row', plate('go', 'Watch', () => quiet(replay(r))), plate('plain', 'Delete', async () => { await remove('eyes', r.id); await vault.drop(r.id).catch(() => {}); history(); }))));
  $('yours').hidden = !box.children.length && !cut.length;
}

/* ---------- The example at the top ---------- */
let demo = null;
function showDemo() {
  const s = createScene($('demo'), { small: true }), beam = $('beam'), widow = $('widow'); s.trail(true); s.radius(.055);
  let p = pretend(s), paused = false; const look = s.look;
  s.look = at => { const r = look(at); if (at && !paused) { const box = $('show').getBoundingClientRect(), d = $('demo').getBoundingClientRect(), w = widow.getBoundingClientRect(); const x0 = w.left + w.width * .36 - box.left, y0 = w.top + w.height * .455 - box.top, x1 = d.left + at.x * d.width - box.left, y1 = d.top + at.y * d.height - box.top; beam.style.transform = `translate(${x0}px,${y0}px) rotate(${Math.atan2(y1 - y0, x1 - x0)}rad) scaleX(${Math.hypot(x1 - x0, y1 - y0) / 100})`; } return r; };
  $('hold').addEventListener('click', () => { paused = !p.toggle(); $('hold').firstChild.textContent = paused ? 'Play' : 'Pause'; });
  demo = { stop() { if (p.on) p.toggle(); s.sleep(true); }, play() { s.sleep(false); if (!p.on && !paused) p.toggle(); } };
  new IntersectionObserver(([e]) => { if (!lab.hidden) return; e.isIntersecting ? demo.play() : demo.stop(); }).observe($('demo'));
}

/* ---------- Doors ---------- */
const phone = matchMedia('(pointer: coarse) and (hover: none)').matches || !navigator.mediaDevices?.getUserMedia;
if (phone) { document.body.classList.add('phone'); $('start').firstChild.textContent = 'Try it with a finger'; $('start').addEventListener('click', () => useMouse()); }
else $('start').addEventListener('click', () => useCamera('live'));
$('stop').addEventListener('click', leave);
$('dev').addEventListener('click', () => dev.toggle());
$('dev-open').addEventListener('click', devTools);
addEventListener('keydown', e => {
  if (e.key === '`' && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); devTools(); }
  // Stop has to be one key away, but never by accident while a map is being filmed.
  if (e.key === 'Escape' && !lab.hidden && !held()) { if (dev.open) dev.toggle(false); else if (!document.fullscreenElement) leave(); }
  if (e.key === 'Tab' && !lab.hidden) { const f = [...lab.querySelectorAll('button,input,a[href]')].filter(x => !x.disabled && x.offsetParent); if (f.length) { const i = e.shiftKey ? 0 : f.length - 1; if (document.activeElement === f[i]) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0].focus(); } } }
});
addEventListener('beforeunload', e => { if (held()) e.preventDefault(); });
addEventListener('pagehide', () => { endShare(); eye.end(); });
addEventListener('pageshow', e => { if (e.persisted && !lab.hidden) leave(); });
showDemo(); history();
