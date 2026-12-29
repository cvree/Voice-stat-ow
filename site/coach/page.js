// The coach on one screen. The bot opens this page with a private link. Without one it coaches a made-up scrim.
import { cut, face, mapArt } from '../room/art.js';
import { drill } from './drill.js';
import { cues, lasts, paced, partAt, scene, textOf } from './stage.js';

const $ = id => document.getElementById(id);
const el = (tag, className = '', ...inside) => { const e = document.createElement(tag); if (className) e.className = className; e.append(...inside.filter(x => x !== null && x !== undefined)); return e; };
const BOT = location.hash.match(/^#bot=([\w-]+)\/([\w-]+)(?:\/(\d+))?$/);
const PARTS = [['what', 'What'], ['when', 'When'], ['where', 'Where'], ['if', 'What if']];
const SLOTS = 10;
let unhear = null;
let R = null, plan = [], timed = null, part = -1, voices = null, chosen = 1, player = null;

const img = (src, className = '') => { const i = el('img', className); i.src = src; i.alt = ''; i.decoding = 'async'; return i; };
const badge = (hero, who) => { const b = el('span', 'badge'), pic = hero && face(hero); b.append(pic ? img(pic) : el('b', '', [...(who || '?')][0].toUpperCase())); b.setAttribute('aria-hidden', 'true'); return b; };
const plate = (className, label) => { const b = el('button', className, el('span', '', label)); b.type = 'button'; return b; };
const by = voice => R.players.find(p => p.voice === voice);

/* ---------- Sound: the coach, and single lines ---------- */
const coachAudio = new Audio(), lineAudio = new Audio();
coachAudio.preload = 'metadata'; lineAudio.preload = 'none';
let lineEnd = 0, lineButton = null, clock = 0, tick = 0, running = false, before = 0;
const silent = () => !timed;

function hush() { lineAudio.pause(); lineButton?.classList.remove('on'); lineButton?.setAttribute('aria-pressed', 'false'); lineButton = null; }
lineAudio.addEventListener('timeupdate', () => { if (lineAudio.currentTime >= lineEnd) hush(); });
lineAudio.addEventListener('ended', hush);
/** One player's line from the recording. Null when there is no sound for it. */
const soundOf = q => q && voices?.(q);
function hear(q, button) {
  const again = lineButton === button;
  hush(); pause();
  if (again) return;
  const s = soundOf(q);
  if (lineAudio.dataset.src !== s.url) { lineAudio.src = s.url; lineAudio.dataset.src = s.url; }
  const go = () => { lineAudio.currentTime = s.from; lineEnd = s.to; lineAudio.play().catch(hush); };
  lineButton = button; button.classList.add('on'); button.setAttribute('aria-pressed', 'true');
  if (lineAudio.readyState) go(); else { lineAudio.addEventListener('loadedmetadata', go, { once: true }); lineAudio.load(); }
}

/** The line itself, as a speech bubble. It is a button when the line can be played. */
function bubble(q, note = '') {
  const can = soundOf(q), b = el(can ? 'button' : 'div', 'bubble');
  b.append(el('small', '', q.who, note && el('i', '', note)), el('q', '', q.text));
  if (can) { b.type = 'button'; b.setAttribute('aria-pressed', 'false'); b.setAttribute('aria-label', `Hear ${q.who}: ${q.text}`); b.append(el('span', 'ear')); b.addEventListener('click', () => hear(q, b)); }
  return b;
}

/* ---------- The stage ---------- */
let shown = '';
function dress(s) {
  if (shown === s.key) return;
  shown = s.key;
  const stage = $('stage'), old = $('cast').firstElementChild, group = el('div', `group n${s.heroes.length}`);
  stage.dataset.tone = s.tone;
  for (const h of s.heroes) if (cut(h)) { const i = img(cut(h)); i.dataset.hero = h; group.append(i); }
  $('cast').replaceChildren(group);
  if (old) old.remove();
  $('kicker').hidden = !s.kicker; $('kicker').textContent = s.kicker;
  $('title').textContent = s.title; $('title').classList.toggle('long', s.title.length > 18);
  for (const e of [$('kicker'), $('title')]) { e.classList.remove('in'); void e.offsetWidth; e.classList.add('in'); }
}
function show(i) {
  if (part === i) return;
  part = i;
  const p = R.script[i], c = $('caption'), text = textOf(p);
  dress(scene(R, p.about));
  const own = p.clip && by(p.clip.voice);
  c.className = `caption ${p.clip ? 'theirs' : 'says'}`;
  const job = p.about?.show === 'player' && by(p.about.voice)?.job;
  const words = el('span', 'words', ...text.split(' ').flatMap((w, n) => [n ? ' ' : '', el('i', '', w)]));
  // The title already says the job, so the line under it is what to say in the game.
  if (job) c.replaceChildren(el('span', 'cue', el('small', '', 'Say this'), job.say));
  else if (p.clip && !own) {
    const loud = el('span', 'loud', ...Array.from({ length: 7 }, () => el('i')));
    c.classList.add('crowd'); c.replaceChildren(...scene(R, p.about).people.map(x => badge(x.hero, x.who)), loud);
  } else if (p.clip) c.replaceChildren(badge(own.hero, own.who), el('span', 'spoke', el('small', '', own.who, el('span', 'bars', el('i'), el('i'), el('i'), el('i'))), words));
  else c.replaceChildren(words);
  // The voice is the content. Without it the words are read out by a screen reader instead.
  $('status').textContent = silent() ? text : '';
  [...$('reel').children].forEach((li, n) => { li.className = n < i ? 'done' : n === i ? 'on' : ''; });
  if (p.about?.show === 'player') pickPlayer(p.about.voice);
  if (p.about?.fight) pickFight(p.about.fight);
}
function frame(now) {
  if (!running) return;
  if (silent()) { clock += Math.min(.25, (now - before) / 1000); before = now; } else clock = coachAudio.currentTime;
  const end = plan.at(-1).to;
  if (clock >= end || !silent() && coachAudio.ended) return finish();
  const i = partAt(plan, clock), { from, to } = plan[i], along = Math.min(1, (clock - from) / ((to - from) || 1));
  show(i);
  $('reel').children[i]?.style.setProperty('--p', along);
  const words = [...$('caption').querySelectorAll('.words i')], total = words.reduce((n, w) => n + w.textContent.length + 1, 0);
  let sum = 0;
  for (const w of words) { w.classList.toggle('lit', sum / total <= along * 1.04); sum += w.textContent.length + 1; }
  tick = requestAnimationFrame(frame);
}
function label() { $('play').firstElementChild.textContent = running ? 'Pause' : part >= 0 ? 'Carry on' : silent() ? 'Read the coach' : 'Hear the coach'; $('stage').classList.toggle('running', running); }
async function play() {
  hush(); unhear?.();
  if (part < 0) { clock = 0; if (!silent()) coachAudio.currentTime = 0; }
  $('reel').hidden = false; $('next').hidden = false;
  if (!silent()) try { await coachAudio.play(); } catch { timed = null; plan = paced(R.script); clock = plan[Math.max(0, part)].from; }
  running = true; before = performance.now(); label();
  cancelAnimationFrame(tick); tick = requestAnimationFrame(frame);
}
function pause() { if (!running) return; running = false; cancelAnimationFrame(tick); coachAudio.pause(); label(); }
function finish() {
  running = false; cancelAnimationFrame(tick); coachAudio.pause();
  part = -1; shown = '';
  dress({ key: 'end', tone: 'green', kicker: 'That\'s it', title: 'Go play the next one', heroes: R.players.map(p => p.hero).filter(Boolean) });
  $('caption').className = 'caption'; $('caption').textContent = `Played${silent() ? '' : ` in ${lasts(plan)} seconds`}. The same jobs are checked on the next map.`;
  $('next').hidden = true; $('reel').hidden = true; label();
  $('play').firstElementChild.textContent = 'Again';
}
$('play').addEventListener('click', () => running ? pause() : play());
$('next').addEventListener('click', () => {
  const now = scene(R, R.script[Math.max(0, part)].about).key, i = R.script.findIndex((p, n) => n > part && scene(R, p.about).key !== now);
  if (i < 0) return finish();
  clock = plan[i].from + .01; if (!silent()) coachAudio.currentTime = clock;
  show(i); if (!running) play();
});
document.addEventListener('visibilitychange', () => { if (document.hidden && silent()) pause(); });

/* ---------- Fights ---------- */
const outcome = f => f.won === null ? 'unclear' : f.won ? 'won' : 'lost', look = f => `is-${outcome(f)}`;
function drawStrip() {
  $('strip').replaceChildren(...R.fights.map(f => {
    const b = plate(`tile ${look(f)}`, String(f.number)), dots = el('i', 'dots', ...PARTS.map(([k]) => el('i', f.parts[k] ? 'on' : '')));
    b.append(dots); b.dataset.fight = f.number;
    b.setAttribute('aria-label', `Fight ${f.number}, ${f.won === null ? 'result not heard' : outcome(f)}, ${f.count} of 4 said`);
    b.addEventListener('click', () => pickFight(f.number));
    return b;
  }));
}
function pickFight(n) {
  const f = R.fights.find(f => f.number === n);
  if (!f) return;
  chosen = n; hush();
  for (const b of $('strip').children) b.setAttribute('aria-pressed', String(Number(b.dataset.fight) === n));
  const said = f.won === null ? 'Not heard who won' : R.source === 'voice' ? `Sounded ${f.won ? 'won' : 'lost'}` : f.won ? 'Won' : 'Lost';
  const tag = R.best?.fight === n ? 'Copy this one' : R.fix?.fight === n ? 'Fix this one' : '';
  $('call').replaceChildren(
    el('h3', look(f), `Fight ${n} `, el('span', '', said), tag && el('em', '', tag)),
    el('ul', 'four', ...PARTS.map(([k, name]) => { const q = f.parts[k]; return el('li', q ? 'has' : 'missing', el('b', 'slab', el('span', '', name)), ...q ? [badge(q.hero ?? by(q.voice)?.hero, q.who), bubble(q)] : [el('p', '', 'Nobody said it')]); })),
    ...R.fix?.fight === n ? [el('div', 'next', el('p', '', R.fix.text), el('p', 'try', el('small', '', 'Say this instead'), el('q', '', R.fix.say)), R.fix.ask && el('p', 'ask', el('small', '', 'Talk about it'), R.fix.ask))] : []);
}

/* ---------- Jobs ---------- */
function pips(job) {
  const row = el('span', 'pips');
  row.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < SLOTS; i++) row.append(el('i', i < job.bits.length ? job.bits[i] ? 'hit' : 'miss' : ''));
  return el('div', 'habit', row, el('p', '', el('b', '', `${job.hits} of ${job.n}`), ` ${job.does}`));
}
function drawJobs(roles) {
  $('cards').replaceChildren(...R.players.map(p => {
    const card = el('article', `card ${roles[p.hero] || 'any'}`), art = p.hero && cut(p.hero), j = p.job;
    card.dataset.voice = p.voice;
    if (art) { const i = img(art, 'hero'); i.loading = 'lazy'; card.append(i); } else card.append(el('span', 'hero letter', [...p.who][0].toUpperCase()));
    card.append(el('p', 'name', p.who));
    if (p.finished) card.append(el('p', 'finished', el('b', '', 'Habit made'), ` ${p.finished.title}, ${p.finished.hits} of ${p.finished.n}`));
    card.append(el('h3', '', j ? j.title : 'Keep doing that'));
    if (j) {
      card.append(el('p', 'why', j.why), el('p', 'try', el('small', '', 'Say this'), el('q', '', j.say)), pips(j));
      if (j.kept && j.here?.n) card.append(el('p', 'here', el('b', '', `This map: ${j.here.hits} of ${j.here.n}`)));
      if (j.missed?.quote) card.append(el('div', 'was', el('p', '', `Fight ${j.missed.fight}, without it`), bubble(j.missed.quote)));
    }
    if (p.keep) card.append(el('p', 'keep', el('b', '', 'Already good'), ` ${p.keep.does}, ${p.keep.hits} of ${p.keep.n}`));
    return card;
  }));
  $('picker').replaceChildren(...R.players.map(p => { const b = el('button', 'mate', badge(p.hero, p.who), el('span', '', p.who)); b.type = 'button'; b.dataset.voice = p.voice; b.addEventListener('click', () => { hush(); pickPlayer(p.voice); }); return b; }));
  pickPlayer(R.players[0]?.voice);
}
function pickPlayer(voice) {
  player = voice;
  for (const e of [...$('cards').children]) e.classList.toggle('now', e.dataset.voice === voice);
  for (const b of $('picker').children) b.setAttribute('aria-pressed', String(b.dataset.voice === voice));
}

/* ---------- Fights you set up, and the team's job ---------- */
function drawRest() {
  $('setups').hidden = !R.setups.length;
  $('setup-list').replaceChildren(...R.setups.map(s => {
    const mate = R.players.find(p => p.who === s.followed?.who);
    return el('li', '', el('b', 'slab', el('span', '', 'Fight', el('br'), String(s.fight))), badge(s.hero ?? by(s.voice)?.hero, s.who), bubble(s, `${Math.round(s.lead)}s early`),
      s.followed && el('p', 'then', mate && badge(mate.hero, mate.who), el('span', '', s.followed.who ? `${s.followed.who} ${s.followed.did}` : `You ${s.followed.did}`)));
  }));
  $('more').hidden = R.setups.length < 4; $('setup-list').className = '';
  const l = R.loop, open = l?.open?.[0];
  $('loop').hidden = !l?.n;
  if (l?.n) $('loop').replaceChildren(...[['yes', l.answered, 'answered'], ['did', l.followed, 'just done'], ['no', l.open.length, 'no answer']].filter(([k, n]) => n || k !== 'did').map(([k, n, name]) => el('li', k, el('b', '', String(n)), el('span', '', name))));
  $('unanswered').replaceChildren(...open ? [el('p', '', `Fight ${open.fight}. Nobody answered this one`), el('div', 'who', badge(open.quote.hero ?? by(open.quote.voice)?.hero, open.quote.who), bubble(open.quote))] : []);
  $('answers').hidden = !l?.n;
  const j = R.team.job;
  $('together').hidden = !j;
  if (!j) return;
  const h = el('h2', '', el('small', '', 'All of you'), j.title); h.id = 'together-title';
  $('together').replaceChildren(el('div', 'line-up', ...R.players.filter(p => p.hero && cut(p.hero)).map(p => { const i = img(cut(p.hero)); i.loading = 'lazy'; return i; })), h, el('p', 'why', j.why), pips(j));
}

$('more').addEventListener('click', () => { $('setup-list').className = 'all'; $('more').hidden = true; });

/* ---------- Start ---------- */
async function open(report, { audio = null, times = null, sound = null } = {}) {
  const { ROLE } = await import('../room/words.js');
  pause(); hush();
  R = report; part = -1; shown = ''; clock = 0; voices = sound;
  timed = audio && cues(R.script, times); plan = timed || paced(R.script);
  if (timed) coachAudio.src = audio; else coachAudio.removeAttribute('src');
  $('ground').style.backgroundImage = `url("${mapArt(R.map)}")`;
  $('reel').replaceChildren(...R.script.map((p, i) => { const li = el('li'); li.style.flexGrow = Math.max(.1, plan[i].to - plan[i].from); return li; }));
  $('reel').hidden = true; $('next').hidden = true; $('play').disabled = false; $('report').hidden = !R.fights.length;
  drawStrip(); drawJobs(ROLE); unhear?.(); unhear = drill($('drill'), R, { onStart: () => { hush(); pause(); } }); drawRest(); label();
  if (R.fights.length) pickFight(R.best?.fight || R.fights[0].number);
}
const none = text => { $('none').hidden = false; $('none').textContent = text; $('report').hidden = true; $('play').disabled = true; };
const json = async url => { const r = await fetch(url); if (!r.ok) throw new Error(String(r.status)); return r.json(); };
/** Two or more things to pick from, drawn like the game's own switch. */
function choices(name, list, pick) {
  const box = el('div', 'switch', ...list.map(([label, value]) => { const b = plate('', label); b.addEventListener('click', () => { mark(value); pick(value); }); b.dataset.value = value; return b; }));
  const mark = value => { for (const b of box.children) b.setAttribute('aria-pressed', String(b.dataset.value === String(value))); };
  box.setAttribute('role', 'group'); box.setAttribute('aria-label', name);
  return { box, mark };
}

async function real([, key, id, n]) {
  let view;
  try { view = await json(`../bot/${key}/${id}`); } catch { return none('Could not get this map from the bot. Check that its window is open, then use its newest link.'); }
  const maps = view.coach || [];
  if (!maps.length) return none('The coach has nothing for this scrim yet. It is ready a few minutes after a map ends.');
  const load = async wanted => {
    const m = maps.find(m => String(m.n) === String(wanted)) || maps.at(-1);
    history.replaceState(null, '', `#bot=${key}/${id}/${m.n}`);
    try {
      const report = await json(m.json), times = m.times ? await json(m.times).catch(() => null) : null;
      // Second 10 of a player's file is second 10 of the scrim.
      const files = new Map((view.audio || []).map(a => [a.name, a.url]));
      await open(report, { audio: m.audio, times, sound: q => files.has(q.voice) && Number.isFinite(q.from) ? { url: files.get(q.voice), from: Math.max(0, q.from - .2), to: q.to + .3 } : null });
      $('none').hidden = true;
    } catch { none('Could not open this map. Try the newest link from the bot window.'); }
    return m.n;
  };
  if (maps.length > 1) { const pick = choices('Map', maps.map(m => [`${m.n}. ${m.map || `Map ${m.n}`}`, m.n]), load); $('source').append(pick.box); pick.mark(await load(n)); }
  else { $('source').hidden = true; await load(n); }
}

async function sample() {
  const [{ parseLog }, { buildCharge }, { matchRoster }, { demoLog, demoSegments, DEMO_LAG }, { coach }] = await Promise.all(['../room/log.js', '../room/charge.js', '../room/import.js', '../room/demo.js', './coach.js'].map(f => import(f)));
  const segments = demoSegments(), log = parseLog(demoLog());
  const game = { log, charge: buildCharge(log), roster: matchRoster([...new Set(segments.map(s => s.speaker))], log), team: 'Harbor', offset: -DEMO_LAG };
  const lines = await json('sample/lines.json').catch(() => null);
  const sound = q => { const l = lines?.find(l => l.voice === q.voice && Math.abs(l.from - q.from) < .2); return l ? { url: 'sample/lines.mp3', from: l.at, to: l.at + l.length } : null; };
  const load = async kind => {
    const file = kind === 'log' ? 'coach' : 'voice-only', report = coach({ segments, game: kind === 'log' ? game : null, map: 'Ilios' });
    const times = await json(`sample/${file}.times.json`).catch(() => null);
    await open(report, { audio: times && `sample/${file}.mp3`, times, sound });
  };
  const pick = choices('What the coach had', [['With game log', 'log'], ['Voice only', 'voice']], load);
  $('source').append(el('p', '', 'Example from a made-up scrim'), pick.box);
  pick.mark('log');
  await load('log');
}
addEventListener('hashchange', () => { if (location.hash.startsWith('#bot=')) location.reload(); });
if (BOT) real(BOT); else sample();
