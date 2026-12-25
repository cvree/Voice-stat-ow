import { FIGHTS, GAMES, POINTS, TEAMS } from './fights.js';
import { LEAD, RUN, STAGE, STEPS, deal, hudAt, kills, firstKill, firstKillRate, planSaid } from './run.js';
import * as twitch from './video.js';
import { sound } from '../room/sound.js';
import { face } from '../room/art.js';

const $ = id => document.getElementById(id);
const view = $('view');
const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
const keep = (key, value) => { try { if (value === undefined) return localStorage.getItem(key); localStorage.setItem(key, value); } catch { return null; } };
const canEmbed = /^https?:$/.test(location.protocol);

const opts = { video: canEmbed && keep('callit.video') !== 'off', mic: false };
const seedIn = Number(new URLSearchParams(location.search).get('run')) || 0;
let run = null;     // { seed, fights: [index], results: [{ pick, right, plan }] }
let F = null;       // the fight on screen
let frame = 0;

const name = side => TEAMS[F.teams[side]];
const logo = id => `<img src="teams/${id}.webp" alt="" width="160" height="160">`;
const cue = text => { $('live').textContent = text; };
const rate = firstKillRate(FIGHTS);

/* ---------- Start ---------- */
function start() {
  stop();
  document.body.dataset.scene = 'start';
  pips();
  view.innerHTML = `<section class="title">
    <h1>Call the fight</h1>
    <p>Five real fights from the OWCS Midseason Championship. Say who wins before the first kill.</p>
    <div class="switches">
      ${canEmbed ? `<label><input type="checkbox" id="opt-video"${opts.video ? ' checked' : ''}><span>Watch the broadcast<small>Loads the video from Twitch</small></span></label>` : ''}
      ${Speech ? `<label><input type="checkbox" id="opt-mic"${opts.mic ? ' checked' : ''}><span>Say my plan out loud<small>Your browser may send your voice to its maker to turn it into text</small></span></label>` : ''}
    </div>
    <button type="button" class="go big" id="begin"><span>Start</span></button>
  </section>`;
  $('opt-video')?.addEventListener('change', e => { opts.video = e.target.checked; keep('callit.video', opts.video ? 'on' : 'off'); });
  $('opt-mic')?.addEventListener('change', e => { opts.mic = e.target.checked; });
  $('begin').onclick = () => begin(seedIn);
}

function begin(seed) {
  seed ||= 1 + Math.floor(Math.random() * 999999);
  run = { seed, fights: deal(seed, FIGHTS), results: [] };
  next();
}

function pips() {
  $('run').innerHTML = run ? run.fights.map((_, i) => {
    const r = run.results[i], state = r ? (r.right ? 'yes' : 'no') : i === run.results.length ? 'now' : '';
    return `<li class="${state}"><span class="quiet">Fight ${i + 1}${r ? r.right ? ', right' : ', wrong' : ''}</span></li>`;
  }).join('') : '';
}

/* ---------- One fight ---------- */
function next() {
  stop();
  const f = FIGHTS[run.fights[run.results.length]], g = GAMES[f.g];
  F = { f, video: g.video, teams: g.teams, kills: kills(f), t: 0, pick: null, shown: 0, over: false, player: null, own: !opts.video, lines: [], said: new Set() };
  document.body.dataset.scene = 'fight';
  pips();
  const side = s => `<div class="team s${s}"><div class="badge">${logo(F.teams[s])}</div><h2>${name(s)}</h2></div>`;
  const five = s => `<ul class="five s${s}" id="five${s}" aria-label="${name(s)}">${'<li><img alt=""></li>'.repeat(5)}</ul>`;
  view.innerHTML = `<section class="hud">${side(0)}
      <div class="point" id="point"><small>${POINTS[f.p]}</small><b><span id="pct0"></span><span id="pct1"></span></b><small>${STAGE[f.s]}</small></div>
    ${side(1)}<div class="lineup">${five(0)}${five(1)}</div></section>
    <section class="stage${F.own ? ' own' : ''}" id="stage"><div id="screen" class="screen"></div>
      <div class="count" id="count" aria-hidden="true"><b id="n0">5</b><i>v</i><b id="n1">5</b></div><p class="shout" id="shout"></p></section>
    <section class="call" id="call"></section>`;
  ask();
  draw(true);
  if (F.own) roll(); else watch();
  view.focus({ preventScroll: true });
}

async function watch() {
  const mine = F;
  hold('Loading the broadcast');
  try {
    const player = await twitch.open($('screen'), F.video, F.f.t);
    if (mine !== F) { player?.close(); return; }
    F.player = player;
    hold('Press play on the video if it has not started');
    roll();
  } catch { if (mine === F) alone('Twitch did not load, so this fight plays without the video.'); }
}
function hold(text) {
  F.waiting = true;
  $('timer').hidden = true;
  $('wait').innerHTML = `${text}. <button type="button" class="text" id="skip-video">Play without it</button>`;
  $('skip-video').onclick = () => alone('');
}
function alone(why) {
  F.player?.close(); F.player = null; F.own = true;
  $('screen').replaceChildren();
  $('stage').classList.add('own');
  if ($('wait')) { $('wait').textContent = why; $('timer').hidden = false; }
  roll();
}

function ask() {
  $('call').innerHTML = `<h1>Who wins this fight?</h1>
    <div class="picks">${[0, 1].map(s => `<button type="button" class="pick s${s}" data-pick="${s}"><span>${name(s)}</span></button>`).join('')}</div>
    <div class="timer" id="timer"><i></i><span id="left"></span></div><p class="wait" id="wait"></p>${opts.mic ? planRow() : ''}`;
  for (const b of $('call').querySelectorAll('[data-pick]')) b.onclick = () => pick(Number(b.dataset.pick));
  if (opts.mic) listen();
}
const planRow = () => `<div class="plan"><ol>${STEPS.map(([k, label]) => `<li data-step="${k}">${label}</li>`).join('')}</ol><p id="heard">Say your plan</p></div>`;

function pick(side) {
  if (F.pick !== null || F.t >= LEAD || F.over) return;
  F.pick = side;
  sound.play('lock');
  for (const b of $('call').querySelectorAll('[data-pick]')) { b.setAttribute('aria-pressed', b.dataset.pick == side); if (b.dataset.pick != side) b.disabled = true; }
  cue(`You called ${name(side)}.`);
}

/* The clock: the video's when there is one, the page's own when there is not. */
function roll() {
  cancelAnimationFrame(frame);
  let last = performance.now();
  const step = now => {
    if (!F || F.over) return;
    if (F.own) F.t += Math.min(.25, (now - last) / 1000);
    else {
      const at = F.player?.time();
      if (at != null) {
        if (F.waiting) { F.waiting = false; $('timer').hidden = false; $('wait').textContent = ''; }
        F.t = Math.max(0, at - F.f.t);
      }
    }
    last = now;
    draw();
    if (F.t >= F.f.len) return reveal();
    frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
}

function draw() {
  const hud = hudAt(F.f, F.t);
  const key = JSON.stringify(hud);
  if (key !== F.key) {
    F.key = key;
    for (const s of [0, 1]) {
      [...$(`five${s}`).children].forEach((el, i) => {
        const hero = hud.heroes[s][i], img = el.firstChild;
        el.classList.toggle('dead', hud.dead[s][i]);
        if (img.dataset.hero !== hero) { img.dataset.hero = hero; img.src = face(hero); }
        img.alt = hud.dead[s][i] ? `${hero}, down` : hero;
      });
      $(`n${s}`).textContent = hud.alive[s];
      $(`pct${s}`).textContent = `${hud.pct[s]}%`;
    }
    $('point').dataset.holder = hud.holder ?? '';
    $('count').dataset.up = hud.alive[0] === hud.alive[1] ? '' : hud.alive[0] > hud.alive[1] ? 0 : 1;
  }
  const down = F.kills.filter(k => k.at <= F.t);
  if (down.length < F.shown) F.shown = down.length;      // the viewer moved the video back
  if (down.length > F.shown) {
    const k = down[down.length - 1];
    F.shown = down.length;
    const el = $('shout');
    el.innerHTML = `<img src="${face(k.hero)}" alt=""><span>${k.hero} down</span>`;
    el.className = `shout s${k.side}`;
    void el.offsetWidth; el.classList.add('hit');
    sound.play(F.pick === null || k.side !== F.pick ? 'kill' : 'loss');
  }
  const left = $('left');
  if (left && !F.locked) {
    const s = Math.max(0, LEAD - F.t);
    $('timer').style.setProperty('--left', s / LEAD);
    if (s > 0) left.textContent = Math.ceil(s);
    else lock();
  }
}

// First blood: no more calls, and no more plan.
function lock() {
  F.locked = true;
  hush(1500);
  $('call').querySelector('h1').textContent = F.pick === null ? 'Too late to call' : `You called ${name(F.pick)}`;
  $('timer').outerHTML = '<div class="row center"><button type="button" class="plain" id="ahead"><span>Skip to the result</span></button></div>';
  $('ahead').onclick = reveal;
  $('call').querySelector('.picks').remove();
}

/* ---------- The plan, spoken ---------- */
let ear = null;
function listen() {
  const mine = F, heard = [];
  try { ear = new Speech(); } catch { return; }
  const me = ear;
  me.lang = 'en-US'; me.continuous = true; me.interimResults = true;
  let done = [];
  me.onresult = e => {
    if (mine !== F || F.over) return;
    heard.length = 0;
    for (const r of e.results) heard.push(r[0].transcript);
    F.lines = [...done, ...heard];
    const { heroes } = hudAt(F.f, Math.min(F.t, LEAD)), all = heroes.flat(), us = F.pick;
    const said = us === null ? planSaid(F.lines, all, all) : planSaid(F.lines, heroes[us], heroes[1 - us]);
    for (const k of said) if (!F.said.has(k)) { sound.play('step'); $('call').querySelector(`[data-step=${k}]`)?.classList.add('on'); }
    F.said = said;
    for (const li of $('call').querySelectorAll('[data-step]')) li.classList.toggle('on', said.has(li.dataset.step));
    if ($('heard')) $('heard').textContent = F.lines.at(-1)?.trim().slice(-90) || '';
  };
  me.onerror = e => {
    if (mine !== F || e.error === 'no-speech' || e.error === 'aborted') return;
    opts.mic = false;
    if ($('heard')) $('heard').textContent = e.error === 'not-allowed' ? 'The microphone is blocked for this page.' : 'This browser could not turn speech into text.';
  };
  // Browsers stop listening after a pause. Until the first kill, start again.
  me.onend = () => { done = [...F?.lines ?? []]; if (mine === F && ear === me && !F.locked && opts.mic) try { me.start(); } catch { /* already running */ } };
  try { me.start(); } catch { /* already running */ }
}
function hush(after = 0) {
  const old = ear;
  ear = null;
  if (old) setTimeout(() => { try { old.stop(); } catch { /* already stopped */ } }, after);
}

/* ---------- The result ---------- */
function reveal() {
  if (F.over) return;
  F.over = true;
  cancelAnimationFrame(frame);
  hush();
  F.t = F.f.len;
  F.player?.pause();
  const { f } = F, right = F.pick === f.won, first = firstKill(f), won = f.won;
  run.results.push({ pick: F.pick, right, plan: F.said.size });
  pips();
  draw();
  $('count').innerHTML = `<b>${f.lost[1]}</b><i>–</i><b>${f.lost[0]}</b>`;      // kills, now that it is over
  $('count').dataset.up = won;
  sound.play(right ? 'win' : 'defeat');
  const verdict = F.pick === null ? 'No call' : right ? 'Called it' : 'Wrong call';
  document.body.dataset.scene = 'result';
  $('call').innerHTML = `<div class="verdict ${right ? 'yes' : 'no'}"><h1>${verdict}</h1>
      <div class="won s${won}">${logo(F.teams[won])}<p><b>${name(won)} won it</b><span>${f.lost[1 - won]} kill${f.lost[1 - won] === 1 ? '' : 's'} to ${f.lost[won]}</span></p></div></div>
    <ol class="down" aria-label="Who went down, in order">${F.kills.map(k => `<li class="s${k.side}"><img src="${face(k.hero)}" alt="${k.hero}, ${name(k.side)}"><span>${Math.round(k.at - LEAD)}s</span></li>`).join('')}</ol>
    <p class="fact">${first === null ? 'Both teams lost a player at the same moment.' : first === won ? `${name(first)} took down ${F.kills[0].hero} first and won.` : `${name(first)} took down ${F.kills[0].hero} first and still lost.`} First kill wins ${Math.round(rate.won / rate.of * 100)}% of these fights.</p>
    ${opts.mic || F.lines.length ? `<p class="fact">Your plan had ${F.said.size} of ${STEPS.length} parts.${F.said.size < STEPS.length ? ` Missing: ${STEPS.filter(([k]) => !F.said.has(k)).map(x => x[1].toLowerCase()).join(', ')}.` : ''}</p>` : ''}
    <div class="row center"><button type="button" class="go" id="on"><span>${run.results.length < run.fights.length ? 'Next fight' : 'See your score'}</span></button><a class="plain" href="${twitch.link(F.video, f.t)}" target="_blank" rel="noopener"><span>Watch on Twitch</span></a></div>`;
  $('on').onclick = () => run.results.length < run.fights.length ? next() : score();
  $('on').focus({ preventScroll: true });
  cue(`${verdict}. ${name(won)} won, ${f.lost[1 - won]} kills to ${f.lost[won]}.`);
}

function score() {
  stop();
  document.body.dataset.scene = 'score';
  pips();
  const n = run.results.filter(r => r.right).length;
  const best = Math.max(n, Number(keep('callit.best')) || 0);
  keep('callit.best', best);
  const title = ['Rough night', 'Rough night', 'Getting there', 'Good read', 'Shot caller', 'Perfect run'][n];
  const plan = opts.mic ? run.results.reduce((s, r) => s + r.plan, 0) : null;
  const url = `${location.origin}${location.pathname}?run=${run.seed}`;
  sound.play(n >= 4 ? 'best' : n >= 3 ? 'win' : 'defeat');
  view.innerHTML = `<section class="title end"><h1><b>${n}</b><small>/${RUN}</small></h1><h2>${title}</h2>
    <p>${plan === null ? `Your best is ${best} of ${RUN}.` : `Your plans covered ${plan} of ${RUN * STEPS.length} parts.`}</p>
    <ul class="recap">${run.fights.map((i, k) => { const f = FIGHTS[i], g = GAMES[f.g], r = run.results[k]; return `<li class="${r.right ? 'yes' : 'no'}"><span>${logo(g.teams[f.won])}</span><p>${TEAMS[g.teams[f.won]]} beat ${TEAMS[g.teams[1 - f.won]]}</p><b>${r.right ? '✓' : '✗'}<span class="quiet">${r.right ? 'you called it' : 'you missed it'}</span></b></li>`; }).join('')}</ul>
    <div class="row center"><button type="button" class="go" id="again"><span>Five more</span></button><button type="button" class="plain" id="share"><span>Challenge a friend</span></button></div>
    <p class="after"><a href="../room/">See your own team's calls in Fight Room</a></p></section>`;
  $('again').onclick = () => begin(0);
  $('share').onclick = async () => {
    const text = `I called ${n} of ${RUN} pro Overwatch fights. Same five fights:`, say = t => { $('share').firstElementChild.textContent = t; };
    try {
      if (navigator.share && matchMedia('(pointer:coarse)').matches) await navigator.share({ text, url });
      else { await navigator.clipboard.writeText(`${text} ${url}`); say('Link copied'); }
    } catch (e) { if (e.name !== 'AbortError') say('Copying is blocked here'); }
  };
  view.focus({ preventScroll: true });
  scrollTo(0, 0);
}

function stop() {
  cancelAnimationFrame(frame);
  hush();
  F?.player?.close();
  F = null;
}

$('sound').setAttribute('aria-pressed', sound.on);
$('sound').onclick = () => $('sound').setAttribute('aria-pressed', sound.toggle());
addEventListener('keydown', e => {
  if (document.body.dataset.scene !== 'fight' || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'ArrowLeft') pick(0);
  if (e.key === 'ArrowRight') pick(1);
});
start();
