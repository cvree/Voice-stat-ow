import { parseLog, heroAt } from './log.js';
import { buildCharge } from './charge.js';
import { buildWords } from './words.js';
import { TAGS } from './calls.js';
import { parseTranscript, matchRoster, speakerFromFile } from './import.js';
import { review, findOffset, ultLabel } from './grade.js';
import { demoLog, demoSegments } from './demo.js';
import { fightScript, pace, board, rounds, breakdown, awards } from './play.js';
import { factors, mapFactors } from './factors.js';
import { face, cut, mapArt } from './art.js';
import { sound } from './sound.js';
import { chanceAt, numbers, addUp } from '../odds/odds.js';
import { WEIGHTS } from '../odds/model.js';
import { mapTurns } from '../odds/turns.js';
import { rows, first as firstJob, barsView, source } from '../odds/bars.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const time = s => `${s < 0 ? '-' : ''}${Math.floor(Math.abs(s) / 60)}:${String(Math.floor(Math.abs(s) % 60)).padStart(2, '0')}`;
const MARK = { right: '✓', close: '≈', wrong: '✕', unsure: '?' };
const WORD = { right: 'Right', close: 'Close', wrong: 'Wrong', unsure: "Can't check" };
const DID = { theirs: 'called their ults', ours: 'shared our ults', plan: 'called the ult plan', target: 'picked the first target', timing: 'called when we go', exit: 'called the way out', confirm: 'confirmed' };
const TABS = [['watch', 'Watch'], ['ults', 'Ults'], ['team', 'Team'], ['setup', 'Your scrim']];
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

const app = { tab: 'watch', fight: 1, who: null, maps: [], map: 0, segments: [], slang: '', demo: true, habit: '', audio: new Map(), error: '', files: [], scrims: [], scrim: null };
let R = null, P = null, T = null, game = null, speed = 1;

/* ---------- Loading and grading ---------- */
function loadDemo() {
  Object.assign(app, { demo: true, segments: demoSegments(), files: [], error: '', habit: '', fight: 3, map: 0, tab: 'watch', slang: '', who: null });
  app.maps = [makeMap(demoLog(), 'demo')];
  settle();
}
function makeMap(text, name) {
  const log = parseLog(text, name);
  return { log, charge: buildCharge(log), offset: 0, sync: null, edits: {}, team: null, roster: {} };
}
function slang() {
  const out = {};
  for (const row of app.slang.split('\n')) {
    const m = row.match(/^\s*(.+?)\s*=\s*(.+?)(\s+ult)?\s*$/i);
    if (m) out[m[1]] = { hero: m[2], ult: Boolean(m[3]) };
  }
  return out;
}
const wordsFor = log => buildWords(log.players.flatMap(p => p.heroes.map(h => h.hero)), slang());

function settle({ sync = true } = {}) {
  const speakers = [...new Set(app.segments.map(s => s.speaker))];
  for (const { log, roster, ...m } of app.maps) {
    const guess = matchRoster(speakers, log), map = app.maps.find(x => x.log === log);
    for (const s of speakers) if (!(s in roster)) roster[s] = guess[s];
    if (m.team) continue;
    const voices = team => speakers.filter(s => log.players.find(p => p.name === roster[s])?.team === team).length;
    map.team = voices(log.teams[1]) > voices(log.teams[0]) ? log.teams[1] : log.teams[0];
  }
  if (sync) for (const m of app.maps) if (app.segments.length && !m.sync?.manual) {
    const last = app.segments.reduce((most, s) => Math.max(most, s.end), 0);
    m.sync = findOffset({ log: m.log, segments: app.segments, words: wordsFor(m.log), range: [-last - 30, m.log.end + 30] });
    m.offset = m.sync.offset;
  }
  game = null;
  render();
}
function compute() {
  const map = app.maps[app.map];
  R = map ? review({ log: map.log, charge: map.charge, words: wordsFor(map.log), segments: app.segments, roster: map.roster, team: map.team, offset: map.offset, edits: map.edits }) : null;
  T = R ? mapTurns(R, map.log, WEIGHTS) : null;
  if (R && !R.fights.some(f => f.number === app.fight)) app.fight = 1;
}
const now = () => app.maps[app.map];
const heroOf = (who, at = 0) => heroAt(now().log, who, at) || R.comms.people.find(p => p.who === who)?.hero;
const pic = (hero, extra = '') => face(hero) ? `<img src="${face(hero)}" alt="" width="150" height="150" ${extra}>` : `<b class="mono">${esc(String(hero || '?').slice(0, 2))}</b>`;
const art = hero => cut(hero) ? `<img src="${cut(hero)}" alt="" loading="lazy">` : '';
const stamp = (v, text = WORD[v]) => `<span class="stamp ${v}">${MARK[v]} ${text}</span>`;

/* ---------- Shell ---------- */
function render() {
  stop(); compute();
  if (!R) app.tab = 'setup';
  const map = now();
  document.body.dataset.tab = app.tab;
  if (map) document.documentElement.style.setProperty('--map', `url("${new URL(mapArt(map.log.map), location.href.split('#')[0])}")`);
  $('match').innerHTML = map ? `${app.maps.length > 1 ? `<select data-change="map" aria-label="Map">${app.maps.map((m, i) => `<option value="${i}"${i === app.map ? ' selected' : ''}>${i + 1}. ${esc(m.log.map)}</option>`).join('')}</select>` : `<span class="where">${esc(map.log.map)}${app.demo ? ' · demo' : ''}</span>`}<span class="score" id="score"></span>` : '';
  if (R) score(app.tab === 'watch' ? app.fight - 1 : Infinity);
  $('nav').innerHTML = TABS.map(([id, label]) => `<button type="button" data-act="tab" data-tab="${id}"${app.tab === id ? ' aria-current="page"' : ''}><span>${label}</span></button>`).join('');
  $('view').className = app.tab;
  $('view').innerHTML = app.tab === 'setup' || !R ? setupView() : { watch: watchView, ults: ultsView, team: teamView }[app.tab]();
  if (app.tab === 'watch' && R?.fights.length) openFight();
  if (app.tab === 'ults') drawGame();
}

// On Watch the score only counts fights already played, so the next result is not given away.
function score(upTo) {
  const count = won => R.fights.filter(f => f.number <= upTo && f.won === won).length, us = count(true), them = count(false);
  $('score').setAttribute('role', 'img'); $('score').setAttribute('aria-label', `Fights won: ${R.team} ${us}, ${R.foe} ${them}`);
  $('score').innerHTML = `<i class="us">${esc(R.team)}</i><b>${us}</b><b>${them}</b><i class="them">${esc(R.foe)}</i>`;
}

/* ---------- Watch a fight ---------- */
function watchView() {
  if (!R.fights.length) return '<p class="empty">No kills in this log, so there are no fights to watch.</p>';
  const f = R.fights.find(x => x.number === app.fight);
  return `<div class="hud" id="hud"></div>
  <section class="steps" id="steps" aria-label="Fight plan checklist"></section>
  <div class="feed" id="feed" role="log" aria-live="off" tabindex="0" aria-label="Fight ${f.number}, line by line"></div>
  <aside class="kills" id="kills" aria-hidden="true"></aside>
  <div class="deck">
    <div class="odds-line" id="odds" role="img"><b></b><svg viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true"><path class="mid" d="M0 20H100"/><path class="run"/></svg></div>
    <div class="fights" role="group" aria-label="Fights">${R.fights.map(x => `<button type="button" data-act="fight" data-fight="${x.number}" class="${x.won === null ? 'even' : x.won ? 'won' : 'lost'}" aria-pressed="${x.number === app.fight}" aria-label="Fight ${x.number}, ${x.won === null ? 'even' : x.won ? 'won' : 'lost'}"><span>${x.number}</span></button>`).join('')}</div>
    <div class="play"><button type="button" class="go round" id="toggle" data-act="toggle" aria-label="Play"></button><input type="range" id="scrub" min="0" max="1000" step="10" value="0" aria-label="Position in the fight"><time id="clock"></time><button type="button" class="speed" data-act="speed" aria-label="Playback speed">${speed}×</button></div>
  </div>`;
}

function openFight(p = 0) {
  const { log } = now(), script = fightScript(R, log, app.fight);
  P = { ...script, pace: pace(script, app.audio.size > 0), p, on: false, shown: -1, drawn: 0, last: 0 };
  P.odds = oddsPath(P, log);
  for (const i of P.items) if (i.kind === 'ult' && cut(i.hero)) new Image().src = cut(i.hero);
  seek(still && !p ? P.pace.length : p);
  if (!still && !p) start();
}
// The win chance over the whole fight, once. Playback shows only the part already played.
function oddsPath(P, log) {
  const m = T.all.find(x => x.number === app.fight)?.m, n = 160;
  return Array.from({ length: n + 1 }, (_, i) => m ? chanceAt(m, log.clock.toGame(P.pace.at(P.pace.length * i / n)), WEIGHTS) : null);
}
function drawOdds() {
  const n = P.odds.length - 1, i = Math.round(n * P.p / P.pace.length), v = P.odds[i], pts = P.odds.slice(0, i + 1).map((c, k) => c === null ? null : [100 * k / n, 38 - 36 * c]).filter(Boolean);
  const text = v === null ? '–' : `${Math.round(100 * v)}%`, box = $('odds');
  if (box.dataset.at === `${i}|${text}`) return;
  box.dataset.at = `${i}|${text}`;
  box.className = `odds-line${v === null ? '' : v >= .5 ? ' us' : ' them'}`;
  box.setAttribute('aria-label', v === null ? 'Win chance: not started' : `Win chance: ${text}`);
  box.firstElementChild.textContent = text; box.querySelector('.run').setAttribute('d', pts.length ? `M${pts.map(p => p.map(x => x.toFixed(1)).join(' ')).join('L')}` : '');
}
function start() {
  if (!P) return;
  if (P.p >= P.pace.length) seek(0);
  P.on = true; P.paint = null; P.last = performance.now(); button(); requestAnimationFrame(tick);
}
function stop() { if (P) P.on = false; player.pause(); if ($('toggle')) button(); }
function button() { const b = $('toggle'); b.innerHTML = P?.on ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>' : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3l14 9-14 9z"/></svg>'; b.setAttribute('aria-label', P?.on ? 'Pause' : 'Play'); $('feed').setAttribute('aria-live', P?.on ? 'polite' : 'off'); }
function tick(t) {
  if (!P?.on) return;
  P.p = Math.min(P.pace.length, P.p + Math.min(.25, (t - P.last) / 1000) * speed); P.last = t;
  const n = P.pace.shown(P.p);
  if (n > P.shown) {
    const f = $('feed'), near = f.scrollHeight - f.scrollTop - f.clientHeight < 80, before = P.heard;
    for (let i = P.shown; i < n; i++) arrive(P.items[i], P.items[i - 1]);
    P.shown = n; P.drawn = 0; steps();
    if (P.heard > before) sound.play('step');
    if (near) follow();
  }
  if (t - P.drawn > 120) { P.drawn = t; draw(); }
  if (P.p >= P.pace.length) { P.on = false; finish(true); button(); return; }
  requestAnimationFrame(tick);
}
function seek(p) {
  P.p = Math.max(0, Math.min(P.pace.length, p)); P.shown = P.pace.shown(P.p);
  const paint = `${P.shown}|${P.p >= P.pace.length}`;
  if (P.paint === paint) { draw(); return; }
  P.paint = paint; $('cutin')?.remove(); score(P.fight.number - 1);
  $('feed').innerHTML = `<h1 class="opener">Fight ${P.fight.number}</h1>${P.items.slice(0, P.shown).map((it, i) => item(it, P.items[i - 1])).join('')}`;
  if (P.p >= P.pace.length) finish();
  steps(); draw(); button(); follow();
}
function follow() {
  const f = $('feed'), end = f.querySelector('.end');
  f.scrollTop = end && end.offsetHeight > f.clientHeight ? f.scrollTop + end.getBoundingClientRect().top - f.getBoundingClientRect().top - 4 : f.scrollHeight;
}
function arrive(it, before) {
  $('feed').insertAdjacentHTML('beforeend', item(it, before));
  $('feed').lastElementChild.classList.add('fresh');
  sound.play(it.kind === 'say' ? 'line' : it.kind === 'ult' ? 'ult' : it.ours ? 'loss' : 'kill');
  if (it.kind === 'say') speak(it.call);
  if (it.kind === 'ult' && !still && cut(it.hero)) {
    $('cutin')?.remove();
    $('view').insertAdjacentHTML('beforeend', `<div id="cutin" class="${it.ours ? 'us' : 'them'}" aria-hidden="true">${art(it.hero).replace('loading="lazy"', '')}<b>${esc(ultOnly(it.hero))}</b></div>`);
    $('cutin').addEventListener('animationend', e => { if (e.target === e.currentTarget) e.target.remove(); });
  }
}
const ultOnly = hero => { const name = ultLabel(hero).replace(`${hero} `, ''); return name === 'ult' ? hero : name; };

const killRow = it => `<div class="kill ${it.ours ? 'bad' : 'good'}">${it.first ? '<em>First</em>' : ''}${it.by ? `<b>${esc(it.by)}</b><span class="a">${pic(it.by)}</span><i aria-hidden="true"></i>` : ''}<span class="b">${pic(it.hero)}</span><b>${esc(it.hero)}</b></div>`;
function item(it, before) {
  if (it.kind === 'kill') return killRow(it);
  if (it.kind === 'ult') { const use = !it.ours && app.segments.length && R.ults.uses.find(u => u.player === it.player && Math.abs(u.at - it.at) < .1); return `<div class="cast ${it.ours ? 'us' : 'them'}">${art(it.hero)}<div><b>${esc(ultOnly(it.hero))}</b><span>${it.ours ? 'Our' : 'Their'} ${esc(it.hero)}</span>${use ? `<em class="${use.warned ? 'ok' : ''}">${use.warned ? `Called by ${esc(use.warned.who)}` : 'No warning'}</em>` : ''}</div></div>`; }
  const c = it.call, again = before?.kind === 'say' && before.call.who === c.who;
  const claims = c.skipped ? [] : R.ults.claims.filter(x => x.call === c.id && x.verdict !== 'unsure' && (x.side === 'theirs' || x.verdict !== 'right')), done = c.skipped ? [] : R.results.filter(x => x.call === c.id);
  const marks = [...claims.map(x => stamp(x.verdict, `${esc(x.hero)}${x.state === 'percent' ? ` ${x.verdict === 'right' ? '' : 'was '}${x.truth}%` : ''}`)), ...done.map(x => stamp(x.worked ? 'right' : 'wrong', x.worked ? 'Worked' : x.kind === 'reset' ? 'Still died' : 'No kill'))];
  return `<button type="button" class="say${c.skipped ? ' cut' : ''}${again ? ' again' : ''}" data-act="line" data-line="${c.id}"><span class="who">${again ? '' : pic(c.hero || heroOf(c.who, c.start))}</span><span class="box"><small>${esc(c.who)}</small>${esc(c.text)}${marks.length ? `<span class="stamps">${marks.join('')}</span>` : ''}</span></button>`;
}
function draw() {
  const { log, charge } = now(), at = P.pace.at(P.p), all = board(R, log, charge, at), side = ours => all.filter(x => x.ours === ours), order = [...side(true), ...side(false)];
  const label = x => x.down ? x.wait : x.active ? 'ULT' : x.up ? 'READY' : x.pct === null ? '–' : `${x.rough ? '~' : ''}${x.pct}%`;
  const heroes = order.map(x => x.hero).join(), key = order.map(x => `${x.hero}${label(x)}${x.down}`).join();
  if (key !== P.key) {
    P.key = key;
    if (P.heroes !== heroes) {
      P.heroes = heroes;
      const box = ours => `<div class="side ${ours ? 'us' : 'them'}" role="img">${side(ours).map(x => `<div class="slot"><span class="shot">${pic(x.hero)}</span><b></b></div>`).join('')}</div>`;
      $('hud').innerHTML = `${box(true)}<b class="vs" aria-hidden="true">VS</b>${box(false)}`;
    }
    $('hud').querySelectorAll('.slot').forEach((el, i) => {
      const x = order[i];
      el.className = `slot${x.down ? ' down' : ''}${x.up ? ' up' : ''}${x.active ? ' live' : ''}`;
      el.style.setProperty('--p', x.up ? 100 : x.pct ?? 0); el.lastElementChild.textContent = label(x);
    });
    for (const [el, ours] of [[$('hud').firstElementChild, true], [$('hud').lastElementChild, false]]) el.setAttribute('aria-label', `${ours ? R.team : R.foe}: ${side(ours).map(x => `${x.hero} ${x.down ? 'down' : x.up ? 'ult ready' : x.active ? 'using ult' : x.pct === null ? 'charge unknown' : `${x.pct}%`}`).join(', ')}`);
    const ups = order.filter(x => x.up).map(x => x.player);
    if (P.on && P.ups && ups.some(n => !P.ups.includes(n))) sound.play('ready');
    P.ups = ups;
  }
  drawOdds();
  const done = 100 * P.p / P.pace.length;
  $('scrub').value = 10 * done; $('scrub').style.setProperty('--at', `${done}%`); $('scrub').setAttribute('aria-valuetext', time(at)); $('clock').textContent = time(at);
}
function steps() {
  const order = id => P.items.findIndex(i => i.call?.id === id);
  $('kills').innerHTML = P.items.slice(0, P.shown).filter(i => i.kind === 'kill').slice(-7).map(killRow).join('');
  if (!app.segments.length) { $('steps').innerHTML = '<h2>No comms yet</h2><p class="latest">Add your voice transcript to see who called what.</p>'; P.heard = 0; return; }
  const done = P.plan.steps.filter(s => s.done && order(s.call) >= 0 && order(s.call) < P.shown), newest = [...done].sort((a, b) => order(a.call) - order(b.call)).at(-1);
  P.heard = done.length;
  $('steps').innerHTML = `<h2>Fight plan <b>${done.length}/${P.plan.steps.length}</b></h2><ol>${P.plan.steps.map(s => { const on = done.includes(s); return `<li class="${on ? 'on' : ''}${s === newest ? ' new' : ''}"><i aria-hidden="true"></i><span>${s.label}</span>${on ? `<small>${esc(s.who)}</small>` : ''}</li>`; }).join('')}</ol><p class="latest">${newest ? `${esc(newest.who)} ${DID[newest.key]}` : 'Listening…'}</p>`;
}
// The face on the result card: whoever called the plan, or whoever got the most kills for the winners.
function star() {
  const { fight: f, plan: p, items } = P;
  if (f.won !== false && p.planned) return heroOf(p.caller, f.start);
  const kills = items.filter(i => i.kind === 'kill' && i.by && i.ours === (f.won === false)).map(i => i.by);
  return kills.sort((a, b) => kills.filter(k => k === b).length - kills.filter(k => k === a).length)[0];
}
const amount = n => Math.round(n).toLocaleString('en-US');
// Why the fight went that way: the first death, who was being shot, and the ults.
function why(f) {
  const { log, charge } = now(), x = factors(log, charge, R.team, log.fights.find(l => l.number === f.number)), d = x.death;
  if (!d) return '';
  const hurt = d.taken ? `Took ${amount(d.taken)} damage from ${d.from} ${d.from === 1 ? 'player' : 'players'} in 5 seconds${d.healed ? `, healed ${amount(d.healed)}` : ''}. ` : '';
  const after = d.rezzed ? 'Then got resurrected.' : d.trade ? `${d.ours ? 'We' : 'They'} got ${esc(d.trade.hero)} back ${d.trade.after < 1 ? 'right away' : `${d.trade.after.toFixed(1)}s later`}.` : `${d.ours ? 'We' : 'They'} did not trade it.`;
  const most = x.damage && Math.max(1, ...x.damage.ours.concat(x.damage.theirs).map(p => p.taken));
  const bars = (list, cls) => `<ul class="${cls}" aria-label="${esc(cls === 'us' ? R.team : R.foe)}">${list.map(p => `<li class="${p.died ? 'dead' : ''}" style="--w:${(p.taken / most).toFixed(3)}"><span>${pic(p.hero)}</span><i></i><b>${amount(p.taken)}</b><small>${esc(p.hero)}${p.died ? ', died' : ''}</small></li>`).join('')}</ul>`;
  const held = x.held.filter(h => h.ours);
  return `<div class="first ${d.ours ? 'them' : 'us'}"><span class="shot">${pic(d.hero)}</span><div><small>First death</small><b>${d.ours ? 'Our' : 'Their'} ${esc(d.hero)}</b><p>${d.by ? `${esc(d.by)} got the kill. ` : ''}${hurt}${after}</p></div></div>
    ${x.damage ? `<h3>Damage taken</h3><div class="taken">${bars(x.damage.ours, 'us')}${bars(x.damage.theirs, 'them')}</div>` : ''}
    <p class="spent"><span>Ults used <b class="us">${x.ults.ours}</b><b class="them">${x.ults.theirs}</b></span>${held.length ? `<span>Died with ult ready <b>${held.map(h => esc(h.hero)).join(', ')}</b></span>` : ''}</p>`;
}
const percent = v => `${Math.round(100 * v)}%`;
const talked = x => !app.segments.length ? '' : x.lines.length ? `Just before: “${esc(x.lines.at(-1).text)}”` : x.silent === null ? 'Nobody had said a word yet.' : `Nobody had spoken for ${Math.round(x.silent)} seconds.`;
// The kill that moved the odds most, what was said before it, and how a lost fight was left.
function turning(f) {
  const x = T.all.find(t => t.number === f.number), k = f.won === false ? x?.worst : f.won ? x?.best : null, g = x?.gone;
  if (!k) return '';
  const after = !g ? '' : `<p>Two down for good at ${time(g.at)}. ${!app.segments.length ? '' : !g.call ? 'Nobody called reset. ' : g.after < 0 ? 'Reset was already called. ' : `Reset called ${g.after < 1 ? 'right away' : `${Math.round(g.after)}s later`}. `}${g.deaths || g.ults ? `After that: ${[g.deaths && `${g.deaths} more died`, g.ults && `${g.ults} ${g.ults === 1 ? 'ult' : 'ults'} used`].filter(Boolean).join(', ')}.` : 'Nobody else died.'}</p>`;
  return `<h3>Turning point</h3><div class="turn"><p class="jump"><span>${percent(k.chance - k.swing)}</span><i aria-hidden="true">→</i><b class="${k.swing < 0 ? 'them' : 'us'}">${percent(k.chance)}</b><small>win chance when ${k.side === 0 ? 'our' : 'their'} ${esc(k.hero)} died</small></p><p>${talked(k)}</p>${after}</div>`;
}
function finish(fresh) {
  const { fight: f, plan: p } = P, next = R.fights.find(x => x.number === f.number + 1), missing = p.steps.filter(s => !s.done), comms = app.segments.length > 0;
  const line = !comms ? `We lost ${f.ourDeaths}. They lost ${f.theirDeaths}.` : !p.planned ? 'Nobody called a plan.' : p.followed === null ? `${p.caller} called a plan.` : !p.followed ? `${p.caller} called it. We didn't do it.` : f.won ? `${p.caller}'s plan worked.` : `We followed ${p.caller}'s plan and still lost.`;
  score(f.number);
  $('feed').insertAdjacentHTML('beforeend', `<section class="end ${f.won === null ? 'even' : f.won ? 'won' : 'lost'}${fresh ? ' fresh' : ''}">${art(star()).replace('loading="lazy"', '')}<h2>${f.won === null ? 'Draw' : f.won ? 'Victory' : 'Defeat'}</h2><p class="line">${esc(line)}</p>
    ${why(f)}
    ${turning(f)}
    ${p.jobs.length ? '<h3>The plan</h3>' : ''}${p.jobs.length ? `<ul>${p.jobs.map(j => `<li class="${j.done === null ? 'na' : j.done ? 'yes' : 'no'}"><b>${j.done === null ? '–' : j.done ? '✓' : '✕'}</b><span>${esc(j.label)}<small>${esc(j.note)}</small></span></li>`).join('')}</ul>` : ''}
    ${!comms ? '' : missing.length ? `<p class="missing"><b>Never said</b> ${missing.map(s => `<span>${s.label}</span>`).join('')}</p>` : '<p class="missing"><b>Every step was said.</b></p>'}
    <div class="row">${next ? `<button type="button" class="go" data-act="fight" data-fight="${next.number}"><span>Next fight</span></button>` : '<button type="button" class="go" data-act="tab" data-tab="ults"><span>See the ults</span></button>'}<button type="button" class="plain" data-act="again"><span>Again</span></button></div></section>`);
  if (fresh && f.won !== null) sound.play(f.won ? 'win' : 'defeat');
  follow();
}

/* ---------- One line, up close ---------- */
function openLine(id) {
  const c = R.calls.find(x => x.id === id);
  if (!c) return;
  const claims = R.ults.claims.filter(x => x.call === id), done = R.results.filter(x => x.call === id), can = app.audio.has(c.speaker);
  $('sheet').dataset.from = id;
  $('sheet').innerHTML = `<button type="button" class="shut" data-act="shut" aria-label="Close">✕</button><div class="quote"><span class="who">${pic(c.hero || heroOf(c.who, c.start))}</span><p><small>${esc(c.who)} · ${time(c.start)}</small>${esc(c.text)}</p></div>
    ${c.skipped ? '<p class="fine">You took this line out of the count.</p>' : `${claims.map(x => `<div class="fact">${pic(x.hero)}<p><b>${esc(ultLabel(x.hero))}</b>${stamp(x.verdict)}<small>${x.side === 'theirs' ? 'Theirs' : 'Ours'}. ${esc(x.note)}</small></p></div>`).join('')}${done.map(x => `<div class="fact"><p>${stamp(x.worked ? 'right' : 'wrong', x.worked ? 'Worked' : 'No good')}<small>${esc(x.note)}</small></p></div>`).join('')}${!claims.length && !done.length ? `<p class="fine">${c.tags.size ? `Counted as: ${[...c.tags].map(t => TAGS[t].toLowerCase()).join(', ')}.` : 'Not counted as a call.'}</p>` : ''}`}
    <div class="row">${can ? `<button type="button" class="go" data-act="hear" data-line="${id}"><span>Hear it</span></button>` : ''}<button type="button" class="plain" data-act="skip" data-line="${id}"><span>${c.skipped ? 'Put it back' : 'Not a real call'}</span></button>${c.claims.length && !c.skipped ? `<button type="button" class="plain" data-act="side" data-line="${id}"><span>Wrong team</span></button>` : ''}</div>`;
  if (!$('sheet').open) $('sheet').showModal();
}
function edit(id, change) {
  const e = now().edits, p = P?.p; e[id] = { ...e[id], ...change };
  const tab = app.tab, y = scrollY;
  if (tab === 'watch') { stop(); compute(); openFight(Math.max(.001, p)); } else { game = null; render(); scrollTo(0, y); }
  openLine(id);
  $('sheet').querySelector('[data-act=skip]').focus();
}

/* ---------- Ults ---------- */
function ultsView() {
  const t = R.ults.trackers.find(x => x.who === app.who) || R.ults.trackers[0], uses = R.ults.uses, warned = uses.filter(u => u.warned).length;
  if (t) app.who = t.who;
  const calls = t ? R.ults.claims.filter(c => c.side === 'theirs' && c.who === t.who) : [];
  return `${t ? `<section class="hero-stat">${art(heroOf(t.who))}<div><p>${R.ults.trackers.length > 1 ? R.ults.trackers.map(x => `<button type="button" data-act="who" data-who="${esc(x.who)}" aria-pressed="${x === t}">${esc(x.who)}</button>`).join('') : esc(t.who)}</p><h1>${t.right}<small>/${t.graded}</small></h1><p class="big">ult calls right</p><p class="off">${t.averageMiss === null ? '' : `% calls were off by <b>${Math.round(t.averageMiss)}</b> on average`}</p></div></section>` : `<p class="empty">${app.segments.length ? 'Nobody called an enemy ult on this map.' : 'Add your voice transcript to see who tracked ults.'}</p>`}
  <section class="game" id="game" hidden></section>
  ${calls.length ? `<section><h2>Every call ${esc(t.who)} made</h2><p class="hint">Tap one to see what was said.</p><div class="tiles">${calls.map(c => `<button type="button" class="${c.verdict}" data-act="line" data-line="${c.call}" aria-label="${esc(`${time(c.at)} ${ultLabel(c.hero)}: ${WORD[c.verdict]}`)}">${pic(c.hero, 'loading="lazy"')}<b>${MARK[c.verdict]}</b></button>`).join('')}</div></section>` : ''}
  ${!app.segments.length ? '' : `<section><h2>We saw ${warned} of ${uses.length} coming</h2><div class="missed">${uses.filter(u => !u.warned).sort((a, b) => b.deaths - a.deaths).map(u => `<button type="button" class="cast them" data-act="open" data-fight="${u.fight || 1}" ${u.fight ? '' : 'disabled'}>${art(u.hero)}<div><b>${esc(ultOnly(u.hero))}</b><span>${u.fight ? `Watch fight ${u.fight}` : 'Between fights'}</span>${u.deaths ? `<em>${u.deaths} died</em>` : ''}</div></button>`).join('') || '<p class="hint">Every enemy ult was called ahead of time.</p>'}</div></section>`}`;
}
const notch = (v, cls) => `<path class="notch ${cls}" d="M170 100h28" transform="rotate(${v * 3.6} 100 100)"/>`;
const arc = (v, cls) => `<circle class="${cls}" cx="100" cy="100" r="84" pathLength="100" stroke-dasharray="${v} 100"/>`;
function drawGame() {
  const list = game?.list || rounds(R), box = $('game');
  if (!box || !list.length) return;
  game ??= { list, i: 0, guess: 50, open: false, me: 0, them: 0, touched: false };
  const c = list[game.i], names = [...new Set(list.map(x => x.who))], rival = names.length === 1 ? names[0] : 'Comms';
  box.hidden = false;
  if (game.i >= list.length) {
    const face = art(heroOf(list[0].who)), mine = game.me > game.them, tie = game.me === game.them;
    box.innerHTML = `<div class="final ${mine ? 'won' : tie ? 'even' : 'lost'}">${face}<h2>${mine ? 'Victory' : tie ? 'Draw' : 'Defeat'}</h2><p>You ${game.me}, ${esc(rival)} ${game.them}</p><button type="button" class="go" data-act="rematch"><span>Rematch</span></button></div>`;
    return;
  }
  const mine = Math.abs(game.guess - c.truth), theirs = Math.abs(c.miss);
  const clue = c.last === null ? `Not used yet. ${time(c.at)} into the map.` : `Last used ${time(c.last)} ago. ${c.fights} ${c.fights === 1 ? 'fight' : 'fights'} since.`;
  box.innerHTML = `<header><h2>Beat ${esc(rival)}</h2><p class="tally"><span>You <b>${game.me}</b></span><span><b>${game.them}</b> ${esc(rival)}</span></p></header>
    <div class="arena">${art(c.hero)}<div class="meter${game.open ? ' open' : ''}"><svg viewBox="0 0 200 200" aria-hidden="true"><circle class="track" cx="100" cy="100" r="84"/>${arc(game.open ? c.truth : game.guess, game.open ? 'real' : 'mine')}${game.open ? notch(game.guess, 'me') + notch(c.value, 'them') : ''}</svg><b id="guess">${game.open ? c.truth : game.guess}</b></div></div>
    ${game.open ? '' : `<p class="ask">How charged is their <b>${esc(ultLabel(c.hero))}</b>?</p>`}
    ${game.open ? `<div class="reveal"><span class="${mine <= theirs ? 'best' : ''}">You<b>${game.guess}%</b><small>${mine} off</small></span><span class="${theirs <= mine ? 'best' : ''}">${esc(c.who)}<b>${c.value}%</b><small>${theirs} off</small></span></div><button type="button" class="go" data-act="round"><span>${game.i + 1 < list.length ? 'Next ult' : 'Result'}</span></button>`
    : `<p class="hint">${clue}</p><input type="range" id="slider" min="0" max="100" value="${game.guess}" style="--at:${game.guess}%" aria-label="Your guess in percent"><button type="button" class="go" data-act="lock"><span>Lock it in</span></button>`}`;
}

// The answer sweeps up from zero before the winner shows.
function sweep(truth, won) {
  if (still) return;
  const ring = $('game').querySelector('.real'), box = $('guess'), t0 = performance.now(), i = game.i;
  $('game').classList.add('wait');
  setTimeout(() => sound.play('reveal'), 150);
  const step = t => {
    if (game?.i !== i || !box.isConnected) { $('game')?.classList.remove('wait'); return; }
    const k = Math.min(1, (t - t0) / 900), v = Math.round(truth * (1 - (1 - k) ** 3));
    ring.setAttribute('stroke-dasharray', `${v} 100`); box.textContent = v;
    if (k < 1) requestAnimationFrame(step); else { $('game').classList.remove('wait'); if (won) sound.play('best'); }
  };
  requestAnimationFrame(step);
}

/* ---------- Team ---------- */
function teamView() {
  const { people } = R.comms;
  if (!people.length) return `${firsts()}${costly()}${besides()}<p class="empty">${app.segments.length ? 'No voice lines land on this map. Check the timing in Your scrim.' : 'Add your voice transcript to see who called what.'}</p>`;
  const planned = R.plans.filter(p => p.planned), judged = planned.filter(p => p.followed !== null), kept = judged.filter(p => p.followed), title = awards(R);
  const bars = breakdown(R.calls).filter(k => k.n).sort((a, b) => (a.id === 'other') - (b.id === 'other') || b.n - a.n), top = Math.max(...bars.map(b => b.share));
  const chip = f => { const p = R.plans.find(x => x.fight === f.number); return `<button type="button" data-act="open" data-fight="${f.number}" class="${f.won === null ? 'even' : f.won ? 'won' : 'lost'}" aria-label="Fight ${f.number}, ${f.won === null ? 'even' : f.won ? 'won' : 'lost'}, ${!p.planned ? 'no plan' : p.followed ? 'plan followed' : p.followed === null ? 'plan called' : 'plan not followed'}"><b>${f.number}</b><i>${!p.planned ? '' : p.followed ? '✓' : p.followed === null ? '–' : '✕'}</i></button>`; };
  const card = p => {
    const own = R.plans.filter(x => x.caller === p.who && x.won !== null), hits = R.results.filter(r => r.who === p.who), main = breakdown(R.calls.filter(c => c.who === p.who)).filter(k => k.n && k.id !== 'other').sort((a, b) => b.n - a.n)[0];
    return `<article class="card"><div class="splash">${art(p.hero)}</div><p class="title">${title[p.who].title}</p><h3>${esc(p.who)}</h3><p>${title[p.who].line}</p><dl><div><dt>Talk time</dt><dd>${Math.round(100 * p.share)}%</dd></div>${own.length ? `<div><dt>Own plans won</dt><dd>${own.filter(x => x.won).length}/${own.length}</dd></div>` : ''}${hits.length ? `<div><dt>Calls that worked</dt><dd>${hits.filter(h => h.worked).length}/${hits.length}</dd></div>` : ''}${main ? `<div><dt>Mostly calls</dt><dd class="text">${main.label}</dd></div>` : ''}</dl></article>`;
  };
  return `<section class="cards" aria-label="Players" tabindex="0">${people.map(card).join('')}</section>
  ${firsts()}
  ${costly()}
  <div class="pair"><section class="plans"><h2>${kept.length ? `Won ${kept.filter(p => p.won).length} of ${kept.length} when we followed the plan` : 'No plan was followed'}</h2><div class="chips">${R.fights.map(chip).join('')}</div><p class="key"><span class="won">Won</span><span class="lost">Lost</span><span>✓ Followed</span><span>✕ Not followed</span></p><p class="hint">${planned.length} of ${R.plans.length} fights had a plan. We followed ${kept.length}${judged.length < planned.length ? ` of the ${judged.length} that could be checked` : ''}.</p></section>
  <section><h2>What we talk about</h2><ul class="bars">${bars.map(b => `<li><span>${b.label}</span><i style="--w:${b.share / top}"></i><b>${Math.round(100 * b.share)}%</b></li>`).join('')}</ul></section></div>
  ${R.debrief.length ? `<section><h2>Talk about these</h2><div class="talk">${R.debrief.map(d => `<button type="button" data-act="open" data-fight="${d.fight}" class="${d.good ? 'good' : ''}"><i>${d.fight}</i><span><b>${esc(d.title)}</b><small>${esc(d.ask)}</small></span></button>`).join('')}</div>
  <label class="habit">One thing for next scrim<input type="text" maxlength="200" data-change="habit" value="${esc(app.habit)}" placeholder="Say their ults before every fight"></label><button type="button" class="go" data-act="copy"><span>Copy for Discord</span></button></section>` : ''}
  ${besides()}`;
}
function costly() {
  if (!T.costly.length) return '';
  const g = T.gone, talk = app.segments.length > 0;
  return `<section><h2>The kills that cost us most</h2><p class="hint">${g.fights ? `${talk ? `We called reset in ${g.called} of ${g.fights} lost fights. ` : ''}${g.deaths} more died after the fight was gone.` : 'We never fell two down for good.'}</p><div class="talk">${T.costly.map(x => `<button type="button" data-act="open" data-fight="${x.number}"><i class="drop-by">−${Math.round(-100 * x.worst.swing)}</i><span><b>Fight ${x.number}: ${esc(x.worst.hero)} died</b><small>${percent(x.worst.chance - x.worst.swing)} to ${percent(x.worst.chance)}. ${talked(x.worst)}</small></span></button>`).join('')}</div></section>`;
}
function besides() {
  const list = rows(addUp([numbers(now().log, R.team)]), 1), job = firstJob(list);
  return `<section><h2>Next to real scrims</h2><p class="hint">Compared with ${source}. ${job ? `Lowest here: <b>${job.title}</b>. ${job.todo} ` : ''}One map is little to go on.</p>${barsView(list)}<p class="hint more-maps"><a href="../odds/#team">Add more maps for a better read</a></p></section>`;
}
function firsts() {
  const { log, charge } = now(), m = mapFactors(log, charge, R.team), top = Math.max(1, ...(m.taken || []).map(p => p.taken)), sum = (m.taken || []).reduce((n, p) => n + p.taken, 0) || 1;
  if (!log.fights.length) return '';
  const head = m.weDied.fights ? `Won ${m.weDied.won} of ${m.weDied.fights} when we died first` : 'We never died first';
  return `<div class="pair"><section><h2>${head}</h2><p class="hint">${m.theyDied.fights ? `When they died first, we won ${m.theyDied.won} of ${m.theyDied.fights}.` : 'They never died first.'}${m.held ? ` We died with an ult ready ${m.held} ${m.held === 1 ? 'time' : 'times'}.` : ''}</p><ul class="firsts" aria-label="First deaths">${m.first.map(p => `<li class="${p.n ? '' : 'none'}"><span>${pic(p.hero)}</span><b>${p.n}</b><small>${esc(p.player)}</small></li>`).join('')}</ul></section>
  ${m.taken ? `<section><h2>Damage taken</h2><ul class="bars">${m.taken.map(p => `<li><span>${esc(p.player)} <small>${amount(p.taken)}</small></span><i style="--w:${p.taken / top}"></i><b>${Math.round(100 * p.taken / sum)}%</b></li>`).join('')}</ul></section>` : ''}</div>`;
}
function summary() {
  const { log, charge } = now(), m = mapFactors(log, charge, R.team), a = [], planned = R.plans.filter(p => p.planned), judged = planned.filter(p => p.followed !== null);
  a.push(`**${log.map}: ${R.team} vs ${R.foe}**${app.demo ? ' (made-up demo scrim)' : ''}`, `Fights won: ${R.fights.filter(f => f.won).length} of ${R.fights.length}`,
    `Plan called: ${planned.length} of ${R.plans.length} fights. Followed: ${judged.filter(p => p.followed).length} of ${judged.length}.`, `Enemy ults called ahead: ${R.ults.uses.filter(u => u.warned).length} of ${R.ults.uses.length}`);
  a.push(`First deaths: won ${m.weDied.won} of ${m.weDied.fights} when we died first, ${m.theyDied.won} of ${m.theyDied.fights} when they did.`);
  if (T.gone.fights) a.push(`Lost fights: reset called in ${T.gone.called} of ${T.gone.fights}, ${T.gone.deaths} more died after it was gone.`);
  for (const t of R.ults.trackers) a.push(`${t.who} ult tracking: ${t.right} of ${t.graded} right${t.averageMiss === null ? '' : `, ${Math.round(t.averageMiss)} points off on % calls`}`);
  a.push('');
  for (const d of R.debrief) a.push(`Fight ${d.fight}: ${d.title}. ${d.why} ${d.ask}`);
  if (app.habit.trim()) a.push('', `Next scrim: ${app.habit.trim()}`);
  return a.join('\n') + '\n';
}

/* ---------- Your scrim ---------- */
function setupView() {
  const map = now(), speakers = [...new Set(app.segments.map(s => s.speaker))], mine = !app.demo, ready = R;
  const sure = map?.sync?.manual || map?.sync?.strength >= 2;
  return `<section class="drop" id="drop"><h1>${mine ? 'Your scrim' : 'Watch your own scrim'}</h1><p>Add the ScrimTime log and your comms transcript. Nothing leaves this device.</p><button type="button" class="go" data-act="pick"><span>${mine ? 'Add more files' : 'Choose files'}</span></button>${mine && !map ? '<p class="err">Now add the ScrimTime log.</p>' : mine && !app.segments.length ? '<p class="err">Add your voice transcript to see who called what.</p>' : ''}${app.error ? `<p class="err" role="alert">${esc(app.error)}</p>` : ''}
    ${app.files.length ? `<ul class="files">${app.files.map(f => `<li><span>${esc(f.name)}</span><span>${esc(f.note)}</span></li>`).join('')}</ul>` : ''}
    ${app.scrims.length > 1 ? `<label class="scrims">Scrim<select data-change="scrim">${app.scrims.map(s => `<option value="${esc(s.id)}"${s.id === app.scrim ? ' selected' : ''}>${esc(new Date(s.startedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }))}</option>`).join('')}</select></label>` : ''}
    <div class="row">${mine && ready ? '<button type="button" class="go" data-act="tab" data-tab="watch"><span>Watch it</span></button>' : ''}<button type="button" class="plain" data-act="${mine ? 'demo' : 'tab'}" data-tab="watch"><span>Back to the demo</span></button></div></section>
  ${mine && map && app.segments.length && !sure ? '<p class="err">The voice and the game do not line up yet. Set the timing below.</p>' : ''}
  ${mine && map ? `<details${sure ? '' : ' open'}><summary>Fix names or timing</summary><div class="form"><label>Our team<select data-change="team">${map.log.teams.map(t => `<option${t === map.team ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>${speakers.map(s => `<label>${esc(s)}<select data-change="roster" data-speaker="${esc(s)}"><option value="">Not in the game</option>${map.log.players.map(p => `<option value="${esc(p.name)}"${map.roster[s] === p.name ? ' selected' : ''}>${esc(p.name)} (${esc(heroAt(map.log, p.name, map.log.end))})</option>`).join('')}</select></label>`).join('')}
    ${app.segments.length ? `<label>Seconds to add to the voice<input type="number" step="0.5" data-change="offset" value="${map.offset}"></label><button type="button" class="plain" data-act="sync"><span>Find the timing for me</span></button><label class="wide">Team words, one per line<textarea rows="3" data-change="slang" placeholder="doggo = Winston&#10;party = Lúcio ult">${esc(app.slang)}</textarea></label>` : ''}</div></details>` : ''}
  <section><h2>Get the files</h2><ol class="how"><li><b>Log the game</b><span>Turn on Gameplay → Workshop Inspector Log File. Host with ScrimTime (DKEEH), with damage and healing logging on.</span></li><li><b>Record the comms</b><span>Type <code>/scrim start</code> in Discord. Everyone who wants to be recorded presses Agree.</span></li><li><b>Stop</b><span>Type <code>/scrim stop</code>. Watch the bot write the transcript, then open it here.</span></li></ol><p class="hint"><a href="../automation/">See how the free bot works</a>. It is new and has not been tried in a real Discord call yet.</p></section>`;
}

async function take(list) {
  app.error = '';
  const fresh = app.demo;
  const next = { maps: fresh ? [] : app.maps.slice(), segments: fresh ? [] : app.segments.slice(), files: fresh ? [] : app.files.slice(), audio: new Map(fresh ? [] : app.audio) };
  const problems = [];
  for (const file of list) {
    try {
      if (/\.(flac|ogg|oga|opus|wav|mp3|m4a|aac)$/i.test(file.name)) { next.audio.set(speakerFromFile(file.name), file); next.files.push({ name: file.name, note: 'Voice' }); continue; }
      if (/\.zip$/i.test(file.name)) throw new Error('Unzip this first, or run it through tools/transcribe.py.');
      const text = await file.text();
      if (/,match_start,/.test(text)) {
        if (next.maps.some(m => m.log.filename === file.name)) continue;
        const map = makeMap(text, file.name);
        next.maps.push(map); next.files.push({ name: file.name, note: `${map.log.map}, ${map.log.fights.length} fights` });
      } else {
        const t = parseTranscript(text, file.name);
        if (!t.segments.length) throw new Error('No speech found in this file.');
        const [first] = t.segments;
        if (next.segments.some(s => s.speaker === first.speaker && s.start === first.start && s.text === first.text)) continue;
        next.segments.push(...t.segments); next.files.push({ name: file.name, note: `${t.segments.length} lines` });
      }
    } catch (e) { problems.push(`${file.name}: ${e instanceof SyntaxError ? 'This file is damaged or not real JSON.' : e instanceof TypeError ? 'This is not a transcript this page can read.' : e.message}`); }
  }
  if (next.files.length) {
    next.maps.sort((a, b) => a.log.filename.localeCompare(b.log.filename));
    if (fresh) Object.assign(app, { habit: '', map: 0, fight: 1, who: null });
    Object.assign(app, next, { demo: false });
  }
  app.error = problems.join(' ');
  app.tab = 'setup';
  settle();
}

/* ---------- From the Discord bot ---------- */
// The bot opens this page from the same computer with a private link. Without one, nothing is fetched.
const BOT = location.hash.match(/^#bot=([\w-]+)\/([\w-]+)$/);
async function fromBot(id) {
  try {
    const get = async url => { const res = await fetch(url); if (!res.ok) throw new Error(); return res; };
    const scrim = await (await get(`../bot/${BOT[1]}/${id}`)).json();
    const files = await Promise.all(scrim.files.map(async f => new File([await (await get(f.url)).blob()], f.name)));
    app.demo = true;
    await take(files);
    Object.assign(app, { demo: false, scrims: scrim.sessions, scrim: scrim.id });
    for (const a of scrim.audio) app.audio.set(a.name, a.url);
    const lined = app.maps.length && app.segments.length && !app.error && app.maps[0].sync?.strength >= 2;
    app.tab = lined ? 'watch' : 'setup';
  } catch { app.error = 'Could not get this scrim from the bot. Check that the bot is running, then open its newest link.'; app.tab = 'setup'; }
  render();
}

const player = new Audio();
let playing = null, stopAt = 0;
player.addEventListener('timeupdate', () => { if (player.currentTime >= stopAt) player.pause(); });
function speak(c) {
  const file = app.audio.get(c.speaker);
  if (!file) return;
  if (playing?.speaker !== c.speaker) { if (playing?.url.startsWith('blob:')) URL.revokeObjectURL(playing.url); playing = { speaker: c.speaker, url: typeof file === 'string' ? file : URL.createObjectURL(file) }; player.src = playing.url; }
  const from = c.start - app.maps[app.map].offset;
  stopAt = from + (c.end - c.start) + .4;
  player.playbackRate = player.defaultPlaybackRate = speed;
  player.currentTime = Math.max(0, from - .3);
  player.play().catch(() => {});
}

const actions = {
  tab(d) { app.tab = d.tab; render(); scrollTo(0, 0); $('nav').querySelector('[aria-current]')?.focus({ preventScroll: true }); },
  fight(d) { app.fight = Number(d.fight); render(); $('view').querySelector(`.fights [data-fight="${d.fight}"]`)?.focus({ preventScroll: true }); },
  open(d) { app.fight = Number(d.fight); app.tab = 'watch'; render(); scrollTo(0, 0); },
  toggle() { if (P.on) stop(); else start(); },
  again() { seek(0); start(); },
  speed(_, el) { speed = speed === 1 ? 2 : speed === 2 ? .5 : 1; el.textContent = `${speed}×`; player.playbackRate = player.defaultPlaybackRate = speed; },
  sound(_, el) { el.setAttribute('aria-pressed', sound.toggle()); sound.play('ready'); },
  line(d) { stop(); openLine(d.line); },
  hear(d) { speak(R.calls.find(c => c.id === d.line)); },
  skip(d) { edit(d.line, { skip: !now().edits[d.line]?.skip }); },
  side(d) { edit(d.line, { side: R.calls.find(c => c.id === d.line).claims[0].side === 'theirs' ? 'ours' : 'theirs' }); },
  shut() { $('sheet').close(); },
  who(d) { app.who = d.who; render(); $('view').querySelector('[data-act=who][aria-pressed=true]')?.focus({ preventScroll: true }); },
  lock() { const c = game.list[game.i], me = Math.abs(game.guess - c.truth), them = Math.abs(c.miss); game.open = true; if (me <= them) game.me++; if (them <= me) game.them++; sound.play('lock'); drawGame(); sweep(c.truth, me <= them); $('game').querySelector('.go').focus({ preventScroll: true }); },
  round() { game.i++; game.guess = 50; game.open = false; drawGame();
    if (game.i >= game.list.length) { if (game.me !== game.them) sound.play(game.me > game.them ? 'win' : 'defeat'); $('game').scrollIntoView({ block: 'center' }); }
    $('game').querySelector('input, .go').focus({ preventScroll: true }); },
  rematch() { game = null; drawGame(); },
  pick() { $('files').click(); },
  demo() { app.audio = new Map(); loadDemo(); },
  sync() { now().sync = null; settle(); },
  copy(_, el) { const say = text => { el.firstElementChild.textContent = text; }; navigator.clipboard?.writeText(summary()).then(() => say('Copied'), () => say('Copying is blocked here')); }
};
const changes = {
  scrim(el) { history.replaceState(null, '', `#bot=${BOT[1]}/${el.value}`); fromBot(el.value); },
  map(el) { app.map = Number(el.value); app.fight = 1; app.who = null; game = null; render(); },
  habit(el) { app.habit = el.value; },
  team(el) { now().team = el.value; game = null; render(); }, roster(el) { now().roster[el.dataset.speaker] = el.value || null; game = null; render(); },
  offset(el) { const m = now(); m.offset = Number(el.value) || 0; m.sync = { manual: true }; game = null; render(); },
  slang(el) { app.slang = el.value; game = null; render(); }
};
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (el) actions[el.dataset.act](el.dataset, el); else if (e.target === $('sheet')) $('sheet').close();
});
document.addEventListener('change', e => { const el = e.target.closest('[data-change]'); if (el) changes[el.dataset.change](el); });
document.addEventListener('input', e => {
  const el = e.target;
  if (el.dataset.change === 'habit') app.habit = el.value;
  if (el.id === 'scrub') { stop(); seek(el.value === '1000' ? P.pace.length : P.pace.length * el.value / 1000); }
  if (el.id === 'slider') { game.guess = Number(el.value); el.style.setProperty('--at', `${el.value}%`); $('guess').textContent = el.value; $('game').querySelector('.mine').setAttribute('stroke-dasharray', `${el.value} 100`); }
});
$('files').addEventListener('change', e => { take([...e.target.files]); e.target.value = ''; });
document.addEventListener('keydown', e => { if (e.key === ' ' && app.tab === 'watch' && P && !$('sheet').open && !e.target.closest('button,input,select,textarea,a')) { e.preventDefault(); actions.toggle(); } });
document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
for (const type of ['dragover', 'drop', 'dragleave']) document.addEventListener(type, e => {
  if (!e.dataTransfer?.types.includes('Files')) return;
  e.preventDefault(); $('drop')?.classList.toggle('over', type === 'dragover');
  if (type === 'drop') take([...e.dataTransfer.files]);
});

$('sheet').addEventListener('close', () => { player.pause(); $('view').querySelector(`[data-line="${$('sheet').dataset.from}"]`)?.focus({ preventScroll: true }); });
// iPhones only play voices after a tap has touched the player once.
let unlocked = false;
document.addEventListener('click', () => { if (!unlocked && app.audio.size) { unlocked = true; player.load(); } }, true);
$('sound').setAttribute('aria-pressed', sound.on);
loadDemo();
if (BOT) fromBot(BOT[2]);
