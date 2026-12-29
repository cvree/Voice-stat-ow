// The Ready page. Everything it knows is read from, and kept in, this browser.
import { showWho } from '../player/share.js';
import { all, clear, get, put, remove } from '../player/store.js';
import { GOOGLE_CLIENT_ID } from './config.js';
import { SOURCE as APPLE, readApple } from './apple.js';
import { SOURCE as TABLE, TEMPLATE, readCsv } from './csv.js';
import { demo } from './demo.js';
import { SOURCE as FITBIT, loadGoogle, readFitbit, revoke, signIn, signedIn } from './fitbit.js';
import { addDays, beatsByDay, beatsWithout, localDay, mergeBeats, mergeReady, withoutSource } from './nights.js';
import { connectStrap } from './strap.js';
import { hm, mapTimes, summary } from './summary.js';

const $ = id => document.getElementById(id);
const el = (tag, className = '', ...inside) => { const e = document.createElement(tag); if (className) e.className = className; e.append(...inside.filter(x => x !== null && x !== undefined && x !== '')); return e; };
const svg = (tag, attrs) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
const plate = (className, label, act) => { const b = el('button', className, el('span', '', label)); b.type = 'button'; b.addEventListener('click', act); return b; };
const art = name => { const i = el('img'); i.src = `../assets/art/cut/${name}.webp`; i.alt = ''; i.loading = 'lazy'; i.decoding = 'async'; return i; };
const title = (id, text) => { const h = el('h2', '', text); h.id = id; return h; };
const long = m => `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`, spoken = m => `${Math.floor(m / 60)} hours ${m % 60} minutes`;
const weekday = (day, style = 'long') => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: style, timeZone: 'UTC' });
const big = (n, of) => el('p', 'big', String(n), el('small', '', of));
const STRAP = 'Heart rate strap';

showWho($('who'), 'ready');
let pretend = null, settings = { id: 'ready' }, strap = null, job = null, heart = null;

/* ---------- One question at a time ---------- */
function ask(heading, text, keys) {
  const d = $('ask');
  $('ask-title').textContent = heading; $('ask-text').replaceChildren(...text.map(t => typeof t === 'string' ? el('p', '', t) : t));
  $('ask-keys').replaceChildren(...keys.map(([label, act, main]) => { const b = plate(main ? 'go' : 'plain', label, () => { d.close(); act?.(); }); return b; }));
  d.showModal();
}
function say(text, bad = false, extra = null) { const s = $('say'); s.className = `say${bad ? ' bad' : ''}`; s.replaceChildren(text, ...extra ? [' ', extra] : []); if (text) s.scrollIntoView({ block: 'center' }); }
const trouble = e => say(e?.plain ? e.message : e?.name === 'QuotaExceededError' ? 'This browser is out of space. Nothing more was saved.' : 'Something went wrong. Nothing was sent anywhere.', true);
// The next step runs inside the press itself, because a browser opens a file picker or Bluetooth only from a press.
function adult(next) {
  if (settings.adult) return next();
  ask('Are you 18 or over?', [], [['Yes', () => { settings.adult = true; put('settings', settings).catch(trouble); next(); }, true], ['No', () => say('Sleep and heart data is for players who are 18 or over for now. The made-up one is for everyone.')]]);
}

/* ---------- Keeping it ---------- */
async function keep({ source, ready, beats }) {
  const old = new Map((await all('ready')).map(r => [r.id, r])), had = new Map((await all('beats')).map(r => [r.id, r]));
  for (const r of ready) await put('ready', mergeReady(old.get(r.id), r));
  for (const [day, points] of beats) await put('beats', mergeBeats(had.get(day), day, source, points));
  return { nights: ready.filter(r => r.sleep).length, days: ready.length, beats: beats.size };
}
async function forget(source) {
  for (const r of await all('ready')) { const left = withoutSource(r, source); if (left?.source !== r.source || !left) await (left ? put('ready', left) : remove('ready', r.id)); }
  for (const r of await all('beats')) { const left = beatsWithout(r, source); if (left?.source !== r.source || !left) await (left ? put('beats', left) : remove('beats', r.id)); }
}
/** Runs one import at a time with a bar and a way to stop it. */
async function bring(work) {
  if (job) return;
  job = new AbortController(); $('reading').hidden = false; $('bar').value = 0; say('');
  try {
    const got = await work({ signal: job.signal, onProgress: p => { $('bar').value = p; } });
    const n = await keep(got);
    const missing = got.missing?.length ? ` Google was not allowed to share ${got.missing.join(' or ')}.` : '', skipped = got.skipped ? ` ${got.skipped} ${got.skipped === 1 ? 'line' : 'lines'} could not be read.` : '';
    await stopPretending(); await draw();
    say(n.days || n.beats ? `${n.nights} ${n.nights === 1 ? 'night' : 'nights'} added.${missing}${skipped}` : `Nothing from the last 120 days was found.${missing}${skipped}`, !(n.days || n.beats));
  } catch (e) { if (job.signal.aborted) say('Stopped. Nothing was kept.'); else trouble(e); } finally { job = null; $('reading').hidden = true; }
}

/* ---------- The view ---------- */
function drawSleep({ sleep }) {
  const box = $('sleep'), top = Math.max(540, ...sleep.nights.map(n => n.minutes || 0)), list = el('ul', 'week');
  if (sleep.usual) list.style.setProperty('--u', sleep.usual / top);
  list.append(...sleep.nights.map((n, i) => {
    const bar = el('i'), col = el('span', 'col', bar, el('em', '', n.minutes === null ? '?' : (n.minutes / 60).toFixed(1))), li = el('li', n.minutes === null ? 'gap' : n.short ? 'short' : '', col, weekday(n.day, 'narrow'));
    col.setAttribute('aria-hidden', 'true'); li.lastChild.replaceWith(el('span', '', el('span', 'sr', `${weekday(n.day)}, ${n.minutes === null ? 'no data' : spoken(n.minutes)}${n.short ? ', a short night' : ''}`), (() => { const s = el('span', '', weekday(n.day, 'narrow')); s.setAttribute('aria-hidden', 'true'); return s; })()));
    if (n.minutes !== null) bar.style.setProperty('--h', n.minutes / top);
    bar.style.animationDelay = `${i * 40}ms`;
    return li;
  }));
  box.replaceChildren(el('div', 'pair', el('h2', '', 'Sleep'), el('b', '', sleep.average === null ? 'No nights' : `${long(sleep.average)} a night`)), list,
    sleep.usual ? el('p', 'key', `Your usual: ${long(sleep.usual)}`) : el('p', '', `${sleep.have} of ${sleep.need} nights until we know your usual.`));
}
function drawBed({ bedtime: b }) {
  const parts = [title('bed-title', 'Same bedtime?')];
  if (b.state === 'known' && b.n) {
    const list = el('ul', 'clock');
    for (const p of b.points) { const dot = el('i', p.near ? '' : 'far', p.at); dot.style.setProperty('--x', Math.min(.9, Math.max(.1, .5 + p.off / 180))); const li = el('li', '', el('span', '', el('span', 'sr', `${weekday(p.day)}: `), weekday(p.day, 'short')), el('span', 'lane', dot)); list.append(li); }
    parts.push(big(b.hit, `of ${b.n}`), el('p', '', `Nights asleep within ${b.limit} minutes of ${b.usual}, your usual.`), list);
  } else parts.push(el('p', '', b.state === 'known' ? 'No bedtimes this week.' : `${b.have} of ${b.need} nights with a bedtime so far.`));
  $('bed').replaceChildren(...parts);
}
function gauge(name, unit, r) {
  const box = el('div', 'gauge', el('h3', 'pair', name)), h = box.firstChild; h.className = ''; h.style.fontSize = '33px';
  if (r.state === 'none') { box.append(el('p', '', 'No number this week.')); return box; }
  box.append(big(Math.round(r.value), unit));
  const when = r.lastNight ? 'Last night' : weekday(r.day);
  if (r.state === 'counting') {
    const fill = el('div', 'fill', ...Array.from({ length: r.need }, (_, i) => el('i', i < r.have ? 'on' : ''))); fill.setAttribute('aria-hidden', 'true');
    box.append(fill, el('p', '', `${r.have} of ${r.need} nights until we know your usual range.`));
    return box;
  }
  const width = r.high - r.low, x = Math.min(.97, Math.max(.03, .25 + (r.value - r.low) / width / 2)), now = el('span', `now${r.side ? ' out' : ''}`), low = el('span', '', String(Math.round(r.low))), high = el('span', '', String(Math.round(r.high)));
  now.style.setProperty('--x', x); low.style.left = '25%'; high.style.left = '75%';
  const scale = el('div', 'scale', el('div', 'band'), now, low, high); scale.setAttribute('aria-hidden', 'true');
  box.append(scale, el('p', '', el('b', '', `${when}: ${r.side ? `${r.side} your usual range` : 'inside your usual range'}.`), el('span', 'sr', ` Your range is ${Math.round(r.low)} to ${Math.round(r.high)}.`)));
  return box;
}
function drawUsual({ resting, hrv }) {
  $('usual').replaceChildren(title('usual-title', 'Your usual'), el('div', 'gauges', gauge('Resting heart rate', 'beats a minute', resting), gauge('Night HRV', 'ms', hrv)), el('p', '', 'About 1 normal night in 20 lands outside. This is not medical advice.'));
}
function drawHeart({ heart: h }) {
  const parts = [art('lucio'), title('heart-title', 'Heart by fight')];
  if (!h) parts.push(el('p', '', 'Wear your watch or strap for a map and it shows up here.'));
  else {
    const W = 1000, H = 220, low = h.low - 6, span = Math.max(20, h.high + 14 - low), X = s => s / h.seconds * W, Y = b => H - (b - low) / span * H;
    const pic = svg('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', role: 'img', 'aria-label': `Heart rate over the map, from ${h.low} to ${h.high} beats a minute.` }), box = el('div', 'chart');
    h.fights.forEach((f, i) => { pic.append(svg('rect', { x: X(f.start), width: X(f.end) - X(f.start), y: 0, height: H, class: f.rose ? '' : 'calm' })); const n = el('b', '', String(i + 1)); n.style.left = `${(f.start + f.end) / 2 / h.seconds * 100}%`; n.setAttribute('aria-hidden', 'true'); box.append(n); });
    // A gap of 20 seconds or more is a gap, not a straight line.
    pic.append(svg('path', { d: h.points.map(([s, b], i) => `${i && s - h.points[i - 1][0] < 20 ? 'L' : 'M'}${X(s).toFixed(1)} ${Y(b).toFixed(1)}`).join('') }));
    const most = el('span', '', `${h.high}`), least = el('span', '', `${h.low}`); most.style.top = `${12 + Y(h.high) - 11}px`; least.style.bottom = '4px'; most.setAttribute('aria-hidden', 'true'); least.setAttribute('aria-hidden', 'true');
    // The chart is taller on a wide screen, so the label is placed by share and not by pixel.
    most.style.top = `${Y(h.high) / H * 88}%`;
    box.prepend(pic); box.append(most, least);
    parts.push(...h.n ? [big(h.hit, `of ${h.n}`), el('p', '', `Fights that pushed your heart rate up. ${h.map}.`)] : [el('p', '', `${h.map}. ${h.fights.length ? 'Not enough beats around the fights to count.' : 'The fight times are not known for this map.'}`)], box);
  }
  $('heart').replaceChildren(...parts);
}
async function pickHabit(habit) {
  if (pretend) pretend.habit = habit; else { settings.habit = habit; await put('settings', settings); }
  await draw(); $('habit').querySelector('button')?.focus({ preventScroll: true });
}
function drawHabit({ habit: h, bedtime, today }) {
  const parts = [art('ana'), title('habit-title', 'Pick one habit')];
  if (!h) {
    const usual = bedtime.usual || '23:30', [a, b] = usual.split(':').map(Number), time = el('input'); time.type = 'time'; time.required = true; time.value = hm(Math.round((a * 60 + b) / 15) * 15 % 1440);
    parts.push(el('p', '', 'Four nights in a row. Then it is yours.'), el('div', 'picks',
      el('div', 'pick', el('h3', '', 'Same bedtime'), el('label', '', 'Asleep around', time), plate('go', 'Pick this', () => { if (!time.reportValidity()) return; const [x, y] = time.value.split(':').map(Number); pickHabit({ type: 'bedtime', target: x * 60 + y, since: today }).catch(trouble); })),
      el('div', 'pick', el('h3', '', '7 hours of sleep'), plate('go', 'Pick this', () => pickHabit({ type: 'hours', target: 420, since: today }).catch(trouble)))));
  } else {
    parts[1].textContent = h.type === 'bedtime' ? `Asleep around ${hm(h.target)}` : '7 hours of sleep';
    const now = h.finished ? h.goal : Math.min(h.run, h.goal), run = el('ul', 'run', ...Array.from({ length: h.goal }, (_, i) => el('li', i < now ? 'on' : '', String(i + 1)))); run.setAttribute('aria-hidden', 'true');
    parts.push(run, el('p', '', el('b', '', h.finished ? 'Done. Four in a row.' : `${now} of ${h.goal} in a row.`), h.n ? ` ${h.done} of ${h.n} nights so far.` : ' It starts tonight.', h.type === 'bedtime' ? ' Within 30 minutes counts.' : ''), el('div', 'starts', plate('plain', h.finished ? 'Pick the next one' : 'Change it', () => pickHabit(null).catch(trouble))));
  }
  $('habit').replaceChildren(...parts);
}
function drawLink({ link: l }) {
  $('link').hidden = l.state === 'none'; if (l.state === 'none') return;
  const slab = (s, name, label) => el('div', name, el('b', '', `${s.hit}`), el('span', '', `of ${s.n}`), el('small', '', `${label}, ${s.days} days`));
  $('link').replaceChildren(art('kiriko'), title('link-title', 'Sleep and your calls'), ...l.state === 'known'
    ? [el('p', '', l.job.title), el('div', 'versus', slab(l.short, 'short', 'After short nights'), slab(l.normal, 'normal', 'After the others')), el('p', '', 'The two may go together. This does not show that sleep caused it.')]
    : [el('p', '', `Shows up after ${l.need} days of each. So far: ${l.short.days} after a short night, ${l.normal.days} after the others.`)]);
}
async function draw() {
  const today = localDay(), data = pretend || { ready: await all('ready'), beats: await all('beats'), comms: await all('comms'), habit: settings.habit };
  const s = summary({ ...data, today }), some = s.state !== 'empty';
  $('view').hidden = $('sleep').hidden = !some; $('intro').hidden = some; $('pretend').hidden = !pretend; $('delete').parentElement.hidden = false;
  if (some) for (const part of [drawSleep, drawBed, drawUsual, drawHeart, drawHabit, drawLink]) part(s);
  drawFitbit(!pretend && data.ready.some(r => (r.from ? Object.values(r.from) : [r.source]).includes(FITBIT)));
}
async function stopPretending() { pretend = null; $('pretend').hidden = true; }

/* ---------- Fitbit ---------- */
function drawFitbit(have = false) {
  if (!GOOGLE_CLIENT_ID) return $('fitbit').replaceChildren(el('p', 'off', 'Not switched on yet.'));
  $('fitbit').replaceChildren(el('div', 'row', plate('go', have ? 'Get new nights' : 'Connect', () => adult(askFitbit)), have || signedIn() ? plate('plain', 'Disconnect', () => disconnect().catch(trouble)) : null));
}
async function readGoogle({ token, scope }) {
  const today = localDay(), from = Date.now() - 35 * 864e5, maps = (await all('comms')).map(mapTimes).filter(t => t && t.from > from).sort((a, b) => b.from - a.from).slice(0, 40).map(t => ({ from: t.from - 60e3, to: t.to + 60e3 }));
  await bring(o => readFitbit({ token, scope, since: addDays(today, -120), maps, ...o }));
}
function askFitbit() {
  const live = signedIn(); if (live) return readGoogle(live);
  // Asked for now, so that the window opens straight from the next press.
  let oauth = null; const ready = loadGoogle().then(o => { oauth = o; }).catch(e => { $('ask').close(); trouble(e); });
  ask('What this page reads', ['Your sleep, resting heart rate and night HRV from the last 120 days, and your heart rate during your maps.', 'It goes from Google to this browser. Nobody else gets it, us included. It stays here until you delete it.'],
    [['Go to Google', async () => { try { if (!oauth) { await ready; if (!oauth) return; } await readGoogle(await signIn(oauth, GOOGLE_CLIENT_ID)); } catch (e) { trouble(e); } }, true], ['Not now']]);
}
const googleLink = () => { const a = el('a', '', 'Remove it on your Google account page.'); a.href = 'https://myaccount.google.com/connections'; a.target = '_blank'; a.rel = 'noopener noreferrer'; return a; };
async function disconnect() {
  job?.abort(); const taken = await revoke();
  await forget(FITBIT); await draw();
  if (taken) say('Disconnected. Your Fitbit data is gone from this device.'); else say('Your Fitbit data is gone from this device. Google still lists the permission.', false, googleLink());
}

/* ---------- Strap ---------- */
function drawLive() {
  const box = $('live'), pic = svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }); pic.append(svg('path', { d: 'M12 21C5 15 2 11.6 2 7.8 2 4.8 4.300 2.700 7 2.700c2 0 3.800 1 5 2.900 1.200-1.900 3-2.900 5-2.900 2.700 0 5 2.100 5 5.100 0 3.800-3 7.200-10 13.200z' }));
  const n = el('b', '', '--'), note = el('p', '', 'Waiting for a beat.'); box.className = 'live'; box.replaceChildren(pic, n, note, plate('plain', 'Stop', () => strap?.stop().catch(trouble))); box.hidden = false;
  const beat = matchMedia('(prefers-reduced-motion: reduce)').matches ? null : pic.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.18)', offset: .16 }, { transform: 'scale(1)', offset: .42 }, { transform: 'scale(1)' }], { duration: 1000, iterations: Infinity }); beat?.pause();
  heart = {
    beat(b) { n.textContent = b.ok ? b.bpm : '--'; note.textContent = b.contact === false ? 'It is not touching your skin.' : 'Saved on this device.'; if (!b.ok) return beat?.pause(); const pace = b.rr.length ? b.rr.reduce((x, y) => x + y) / b.rr.length : 60e3 / b.bpm; if (beat) { beat.updatePlaybackRate(1000 / Math.min(2400, Math.max(270, pace))); if (beat.playState !== 'running') beat.play(); } },
    state(s) { box.classList.toggle('lost', s === 'lost'); if (s === 'lost') { n.textContent = '--'; note.textContent = 'Lost it. Trying again.'; beat?.pause(); } if (s === 'on') note.textContent = 'Connected.'; if (s === 'off') { box.hidden = true; beat?.cancel(); strap = null; $('strap').disabled = false; } }
  };
}
async function findStrap() {
  if (strap) return;
  $('strap').disabled = true;
  try {
    const save = async points => { for (const [day, mine] of beatsByDay(points, undefined, 1)) await put('beats', mergeBeats(await get('beats', day), day, STRAP, mine)); };
    await connectStrap({ save, onBeat: b => heart?.beat(b), onState: s => { if (s === 'on' && !heart) drawLive(); heart?.state(s); if (s === 'off') { heart = null; draw().catch(trouble); say('The strap is off.'); } } }).then(s => { strap = s; });
    await stopPretending(); await draw();
  } catch (e) { $('strap').disabled = false; $('live').hidden = true; heart = null; if (e.name !== 'NotFoundError') say(e.name === 'NotAllowedError' || e.name === 'SecurityError' ? 'Bluetooth is not allowed here. Check the browser settings.' : 'The strap did not connect. Wear it, wake it up and try again.', true); }
}

/* ---------- Buttons ---------- */
$('try').addEventListener('click', () => { pretend = demo(localDay()); draw().then(() => { scrollTo({ top: 0 }); $('stop-demo').focus({ preventScroll: true }); }).catch(trouble); });
$('stop-demo').addEventListener('click', () => stopPretending().then(draw).then(() => { scrollTo({ top: 0 }); $('intro').hidden || $('try').focus({ preventScroll: true }); }).catch(trouble));
$('cancel').addEventListener('click', () => job?.abort(new Error('stopped')));
$('apple').addEventListener('click', () => adult(() => $('apple-file').click()));
$('csv').addEventListener('click', () => adult(() => $('csv-file').click()));
$('apple-file').addEventListener('change', e => { const file = e.target.files[0]; if (file) bring(o => readApple(file, { today: localDay(), ...o })); e.target.value = ''; });
$('csv-file').addEventListener('change', e => { const file = e.target.files[0]; if (file) bring(async () => { if (file.size > 5e6) throw Object.assign(new Error('This table is too big. A few hundred lines is plenty.'), { plain: true }); return readCsv(await file.text()); }); e.target.value = ''; });
$('blank').addEventListener('click', () => { const a = el('a'), url = URL.createObjectURL(new Blob([TEMPLATE], { type: 'text/csv' })); a.href = url; a.download = 'my-nights.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); });
if (navigator.bluetooth) $('strap').addEventListener('click', () => adult(findStrap));
else { $('strap').hidden = true; $('strap-note').textContent = 'This browser cannot do Bluetooth. Chrome or Edge on a computer or an Android phone can.'; }
$('delete').addEventListener('click', () => ask('Delete it all?', ['Every night and every heartbeat on this device. It cannot be undone.'], [['Delete', async () => {
  try {
    job?.abort(); await strap?.stop();
    const google = (await all('ready')).some(r => (r.from ? Object.values(r.from) : [r.source]).includes(FITBIT)), taken = google || signedIn() ? await revoke() : true;
    await clear('ready'); await clear('beats'); await remove('settings', 'ready'); settings = { id: 'ready' }; await stopPretending(); await draw();
    if (taken) say('Gone. Nothing about your sleep or heart is left here.'); else say('Gone from this device. Google still lists the permission.', false, googleLink());
  } catch (e) { trouble(e); }
}, true], ['Keep it']]));
// Closing the tab: whatever the strap sent since the last save goes in now.
for (const kind of ['pagehide', 'visibilitychange']) addEventListener(kind, () => { if (kind === 'pagehide' || document.hidden) strap?.flush().catch(() => {}); });
async function start() {
  drawFitbit();
  // Without storage (a private window in some browsers) the made-up one still works.
  try { settings = await get('settings', 'ready') || settings; await draw(); } catch { say('This browser does not let the page keep anything, so only the made-up one works.', true); }
}
start();
