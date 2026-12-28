// Shows one scrim while it is recorded and written down. The bot opens this page with a private link.
// Without a link nothing is fetched and a made-up scrim plays.
import { face } from '../room/art.js';
import { clock, headline, playerNote, ultsIn } from './view.js';
import { sample } from './sample.js';

const $ = id => document.getElementById(id);
const el = (tag, className = '', text = '') => { const e = document.createElement(tag); if (className) e.className = className; if (text) e.textContent = text; return e; };
const BOT = location.hash.match(/^#bot=([\w-]+)\/([\w-]+)$/);
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const COLOURS = ['#2ea7ff', '#ffd34d', '#54e08a', '#ff8d5c', '#c79bff', '#5ee0e6', '#ff8fb8', '#b8d94a', '#9fb4ff', '#e0b088'];
let state = null, lines = [], rows = new Map(), ults = new Map(), unseen = 0, said = '';

const colour = name => COLOURS[Math.max(0, state.people.findIndex(p => p.name === name)) % COLOURS.length];

/* ---------- Top ---------- */
function drawTop() {
  const h = headline(state, state.people.reduce((n, p) => n + p.lines, 0));
  document.body.dataset.stage = state.stage;
  $('stage').textContent = h.title;
  $('number').replaceChildren(...(h.number || '').split(/(%)/).filter(Boolean).map(t => t === '%' ? el('small', '', t) : document.createTextNode(t)));
  $('detail').textContent = h.detail;
  [...$('track').children].forEach((li, i) => {
    li.className = i < h.step ? 'done' : i === h.step ? 'on' : '';
    li.style.setProperty('--p', i === h.step ? h.part : i < h.step ? 1 : 0);
    if (i === h.step) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
  });
  document.title = `${state.stage === 'writing' ? `${state.percent}% ` : state.stage === 'ready' ? 'Ready: ' : ''}Live transcript: Voice Stat`;
  // Read out at each new stage and every quarter, not at every change.
  const now = state.stage === 'writing' ? `${h.title}, ${Math.floor(state.percent / 25) * 25} percent` : `${h.title}. ${state.stage === 'recording' ? '' : h.detail}`;
  if (now !== said && !(state.stage === 'model' && said.startsWith(h.title))) $('status').textContent = said = now;
  $('empty').lastElementChild.textContent = lines.length ? '' : state.stage === 'recording' ? 'The lines appear here after /scrim stop.' : state.stage === 'ready' ? 'Nobody said anything.' : state.stage === 'failed' ? '' : 'The first lines land here.';
  $('empty').hidden = lines.length > 0;
  $('deck').hidden = state.stage !== 'ready';
}

/* ---------- Players ---------- */
function drawPlayers() {
  const list = $('voices');
  if ([...list.children].map(li => li.dataset.who).join('\n') !== state.people.map(p => p.name).join('\n')) {
    list.replaceChildren(...state.people.map(p => {
      const li = el('li'), top = el('p');
      li.dataset.who = p.name; li.style.setProperty('--c', colour(p.name));
      const mark = el('span', 'mark', [...p.name][0]); mark.setAttribute('aria-hidden', 'true');
      top.append(el('b', '', p.name), el('span'));
      li.append(mark, top, el('canvas'));
      return li;
    }));
  }
  state.people.forEach((p, i) => {
    const li = list.children[i], note = playerNote(p, state.stage, state.turn);
    li.className = `${note.on ? 'on' : ''}${note.bad ? ' bad' : ''}`;
    li.querySelector('p span').textContent = note.text;
    drawVoice(li.querySelector('canvas'), p, colour(p.name));
  });
}
// Faint blocks are talking that is not written down yet. They take the player's colour as it is.
function drawVoice(canvas, p, colour) {
  const scale = devicePixelRatio || 1, width = canvas.clientWidth, height = canvas.clientHeight;
  if (canvas.width !== Math.round(width * scale)) canvas.width = Math.round(width * scale);
  if (canvas.height !== Math.round(height * scale)) canvas.height = Math.round(height * scale);
  const g = canvas.getContext('2d'), length = Math.max(state.stage === 'recording' ? 30 : 1, state.length), x = s => s / length * width;
  g.setTransform(scale, 0, 0, scale, 0, 0); g.clearRect(0, 0, width, height);
  g.fillStyle = 'rgba(200,220,255,.12)'; g.fillRect(0, height / 2 - 1, width, 2);
  const live = state.stage === 'recording', at = p.finished ? Infinity : p.at;
  for (const [a, b] of p.blocks) {
    const from = x(a), w = Math.max(2, x(b) - from), top = height * .12, tall = height * .76;
    g.fillStyle = live ? colour : 'rgba(200,220,255,.32)'; g.fillRect(from, top, w, tall);
    if (!live && at > a) { g.fillStyle = colour; g.fillRect(from, top, at >= b ? w : Math.min(w, x(at) - from), tall); }
  }
  if (state.stage === 'writing' && state.turn === p.name && at !== Infinity) { g.fillStyle = '#fff'; g.fillRect(Math.min(width - 2, x(at)), 0, 2, height); }
}

/* ---------- Lines ---------- */
function bubble(line) {
  const row = el('div', 'said'), text = el('p'), time = el('time', '', clock(line.start));
  row.style.setProperty('--c', colour(line.who));
  text.append(el('b', '', line.who));
  for (const part of ultsIn(line.text)) {
    if (!part.hero) { text.append(part.text); continue; }
    const mark = el('mark'), pic = face(part.hero);
    if (pic) { const img = el('img'); img.src = pic; img.alt = ''; mark.append(img); }
    mark.append(part.text); text.append(mark);
    ults.set(part.hero, (ults.get(part.hero) || 0) + 1);
  }
  row.append(time, text);
  return row;
}
// Players are written down side by side, so a line can belong above one that is already there.
function add(line) {
  const feed = $('feed'), near = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 90;
  let i = lines.length;
  while (i && lines[i - 1].start > line.start) i--;
  const row = bubble(line), next = rows.get(lines[i]), height = feed.scrollHeight;
  lines.splice(i, 0, line); rows.set(line, row);
  feed.insertBefore(row, next || null);
  if (!still) row.classList.add('fresh');
  if (near) feed.scrollTop = feed.scrollHeight;
  else {
    // Hold the reader's place when a line lands above it.
    if (row.offsetTop < feed.scrollTop + feed.offsetTop) feed.scrollTop += feed.scrollHeight - height;
    unseen++;
  }
  drawNewer();
}
function drawNewer() { $('newer').hidden = !unseen; $('newer').textContent = `${unseen} new ${unseen === 1 ? 'line' : 'lines'} ↓`; }
function drawUlts() {
  const top = [...ults].sort((a, b) => b[1] - a[1]).filter(([hero]) => face(hero));
  $('named').hidden = !top.length;
  $('ults').replaceChildren(...top.map(([hero, n]) => { const li = el('li'), img = el('img'); img.src = face(hero); img.alt = hero; li.title = `${hero}: ${n}`; li.append(img, el('b', '', String(n))); return li; }));
}

/* ---------- What arrives ---------- */
// Several lines come at once from one stretch of audio. They land one after the other so each can be seen.
let pending = [], ticking = null;
function land() {
  ticking = null;
  const line = pending.shift();
  if (!line) return;
  add(line); drawTop(); drawUlts();
  if (pending.length) ticking = setTimeout(land, Math.min(120, 900 / pending.length));
}
function settle() { clearTimeout(ticking); ticking = null; for (const l of pending) add(l); pending = []; drawUlts(); }

function take(type, data) {
  if (type === 'all') {
    clearTimeout(ticking); ticking = null; pending = [];
    state = data; lines = []; rows = new Map(); ults = new Map(); unseen = 0;
    $('feed').replaceChildren($('empty'));
    const sorted = [...data.lines].sort((a, b) => a.start - b.start), box = document.createDocumentFragment();
    for (const l of sorted) { const row = bubble(l); lines.push(l); rows.set(l, row); box.append(row); }
    $('feed').append(box); $('feed').scrollTop = $('feed').scrollHeight;
    drawNewer(); drawUlts();
  } else if (type === 'line') { pending.push(data); if (still || document.hidden) settle(); else ticking ??= setTimeout(land, 0); return; }
  else if (type === 'state') { state = data; if (state.stage === 'ready') settle(); }
  else return;
  drawTop(); drawPlayers();
}

$('newer').addEventListener('click', () => { $('feed').scrollTop = $('feed').scrollHeight; });
$('feed').addEventListener('scroll', () => { const f = $('feed'); if (unseen && f.scrollHeight - f.scrollTop - f.clientHeight < 90) { unseen = 0; drawNewer(); } }, { passive: true });
addEventListener('resize', () => { if (state) drawPlayers(); });

if (BOT) {
  const source = new EventSource(`../bot/${BOT[1]}/${BOT[2]}/live`);
  for (const type of ['all', 'state', 'line']) source.addEventListener(type, e => {
    take(type, JSON.parse(e.data));
    // Finished: the bot has nothing more to say, and a new connection would only repeat it.
    if (state.stage === 'ready' || state.stage === 'failed') source.close();
  });
  source.addEventListener('error', () => {
    document.body.dataset.stage = 'failed';
    const lost = source.readyState === EventSource.CLOSED;
    $('stage').textContent = lost ? 'Scrim not found' : 'Lost the bot';
    $('number').replaceChildren();
    $('detail').textContent = lost ? 'Open the newest link from the bot window.' : 'Is its window still open?\nThis page picks up again by itself.';
  });
  $('open').href = `../room/#bot=${BOT[1]}/${BOT[2]}`;
} else {
  $('sample').hidden = false; $('again').hidden = false;
  let stop = sample(take);
  $('again').addEventListener('click', () => { stop(); stop = sample(take); });
}
