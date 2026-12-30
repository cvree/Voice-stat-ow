import { parseLog } from '../room/log.js';
import { demoLog } from '../room/demo.js';
import { face, cut } from '../room/art.js';
import { sound } from '../room/sound.js';
import { chance, moments, curve, numbers, addUp } from './odds.js';
import { WEIGHTS, CHECKED, FROM } from './model.js';
import { deal, answer, average, known } from './game.js';
import { rows, first, barsView, show } from './bars.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const big = n => n.toLocaleString('en-US'), pct = p => Math.round(100 * p);
const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const TABS = [['board', 'The board'], ['game', 'Guess it'], ['team', 'Your team']];
const FIVE = [['Winston', 'Tracer', 'Sojourn', 'Kiriko', 'Lúcio'], ['Reinhardt', 'Genji', 'Cassidy', 'Ana', 'Brigitte']];
const NEXT = { on: 'ult', ult: 'dead', dead: 'on' }, SAY = { on: 'alive', ult: 'alive, ult ready', dead: 'lost this fight' };
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const BEST = 'voicestat.odds.best';
const app = { tab: 'board', board: [['ult', 'on', 'on', 'on', 'on'], ['on', 'on', 'on', 'dead', 'on']], game: null, logs: [], demo: true, team: null, error: '' };

const stateOf = board => ({ lost: board.map(s => s.filter(x => x === 'dead').length), ups: board.map(s => s.filter(x => x === 'ult').length) });
const slot = (side, i, x, tap) => `<${tap ? `button type="button" data-act="slot" data-side="${side}" data-i="${i}"` : 'div'} class="slot${x === 'dead' ? ' down' : x === 'ult' ? ' up' : ''}" style="--p:${x === 'ult' ? 100 : 0}"${tap ? ` aria-label="${side ? 'Their' : 'Our'} ${FIVE[side][i]}: ${SAY[x]}"` : ''}><span class="shot"><img src="${face(FIVE[side][i])}" alt="" width="150" height="150"></span><b aria-hidden="true">${x === 'dead' ? 'LOST' : x === 'ult' ? 'ULT' : ''}</b></${tap ? 'button' : 'div'}>`;
const line = (board, side, tap) => `<div class="side ${side ? 'them' : 'us'}">${board[side].map((x, i) => slot(side, i, x, tap)).join('')}</div>`;

function render() {
  $('nav').innerHTML = TABS.map(([id, label]) => `<button type="button" data-act="tab" data-tab="${id}"${app.tab === id ? ' aria-current="page"' : ''}><span>${label}</span></button>`).join('');
  document.body.dataset.tab = app.tab;
  $('view').className = `odds at-${app.tab}`;
  ({ board: drawBoard, game: drawGame, team: drawTeam })[app.tab]();
}

/* ---------- The board ---------- */
function drawBoard(focus) {
  const s = stateOf(app.board), odds = x => { const k = known(x); return pct(k ? k.won / k.seen : chance(x, WEIGHTS)); };
  const p = odds(s), [a, b] = s.lost, seen = known(s), after = lost => odds({ ...s, lost });
  const all = s.lost.every(n => n === 5);
  $('view').innerHTML = `<h1 class="sr">Who wins this fight?</h1>${line(app.board, 1, true)}
  <section class="verdict"><p>${all ? 'Nobody left' : 'You win'}</p><strong>${all ? '–' : `${p}<small>%</small>`}</strong><div class="split" style="--w:${all ? 50 : p}"><i></i></div>
  <p class="hint">${all ? 'Bring someone back.' : seen ? `Teams were here ${big(seen.seen)} times with ${edge(s.ups[0] - s.ups[1])}. They won ${big(seen.won)}.` : 'This exact fight is rare, so it is worked out from the ones closest to it.'}</p></section>
  ${line(app.board, 0, true)}
  <p class="hint tap">Tap a player: ult ready, lost this fight, alive.</p>
  <div class="ifs">${b < 5 && a < 5 ? `<div class="us"><small>Get a kill</small><b>${after([a, b + 1])}%</b></div><div class="them"><small>Lose one</small><b>${after([a + 1, b])}%</b></div>` : ''}</div>
  <div class="row"><button type="button" class="plain" data-act="clear"><span>Everyone alive</span></button><button type="button" class="go" data-act="tab" data-tab="game"><span>Guess it</span></button></div>
  <details class="more"><summary>Where the odds come from</summary><p>${big(FROM.fights)} fights from ${big(FROM.maps)} real scrim maps, shared openly by <a href="https://github.com/luxdotdev/dataset">Parsertime</a>. A team wins a fight when it loses fewer players. It counts who was lost in the fight, even if they are back by now. Checked on scrims it had not seen:</p><ul class="check">${CHECKED.filter((_, i) => i % 2 === 0 || i === 9).map(([said, was]) => `<li><span>Said ${Math.round(said)}%</span><b>${Math.round(was)}% won</b></li>`).join('')}</ul><p>It does not know your heroes, the map or who is hurt. <a href="../docs/odds.html">How it works</a></p></details>`;
  if (focus) $('view').querySelector(focus)?.focus({ preventScroll: true });
  return p;
}
const edge = n => n > 1 ? '2 or more extra ults' : n === 1 ? '1 extra ult' : n === 0 ? 'even ults' : n === -1 ? '1 ult fewer' : '2 or more ults fewer';

/* ---------- Guess it ---------- */
const boardFor = q => q.lost.map((dead, side) => { const ults = side ? Math.max(0, -q.edge) : Math.max(0, q.edge); return FIVE[side].map((_, i) => i >= 5 - dead ? 'dead' : i < ults ? 'ult' : 'on'); });
const best = () => { try { return Number(localStorage.getItem(BEST)) || null; } catch { return null; } };
function drawGame() {
  const g = app.game ??= { list: deal(), i: 0, guess: 50, open: false, misses: [] };
  if (g.i >= g.list.length) {
    const avg = average(g.misses), old = best(), record = old === null || avg < old;
    if (record) try { localStorage.setItem(BEST, String(avg)); } catch { /* private window */ }
    $('view').innerHTML = `<div class="final ${avg <= 12 ? 'won' : avg <= 20 ? 'even' : 'lost'}"><img src="${cut(avg <= 12 ? 'Winston' : avg <= 20 ? 'Lúcio' : 'Reinhardt')}" alt=""><h2>${avg} off</h2><p>${avg <= 12 ? 'You read fights well.' : avg <= 20 ? 'Close. Play it again.' : 'The first death decides more than it feels like.'}</p><p class="hint">Average miss over ${g.list.length} fights.${record ? ' Your best yet.' : ` Your best is ${old}.`}</p><button type="button" class="go" data-act="again"><span>Play again</span></button></div>`;
    return;
  }
  const q = g.list[g.i], truth = answer(q), board = boardFor(q), miss = Math.abs(g.guess - truth);
  $('view').innerHTML = `<h1 class="ask">How often do you win this?<small>${g.i + 1} of ${g.list.length}</small></h1>
  ${line(board, 1)}<p class="sr">You lost ${q.lost[0]}, they lost ${q.lost[1]}. You have ${edge(q.edge)}.</p>
  <section class="verdict${g.open ? ' open' : ''}"><strong id="guess">${g.open ? truth : g.guess}<small>%</small></strong><div class="split" id="split" style="--w:${g.open ? truth : g.guess}"><i></i>${g.open ? `<em style="--at:${g.guess}">You</em>` : ''}</div>
  <p class="hint">${g.open ? `${miss === 0 ? 'Exactly right.' : `You said ${g.guess}%, ${miss} off.`} Teams won ${big(q.won)} of ${big(q.seen)}.` : 'Each ULT is one more than the other team has.'}</p></section>
  ${line(board, 0)}
  ${g.open ? '' : `<input type="range" id="slider" min="0" max="100" value="${g.guess}" style="--at:${g.guess}%" aria-label="Your guess in percent">`}
  <button type="button" class="go wide" data-act="${g.open ? 'next' : 'lock'}"><span>${!g.open ? 'Lock it in' : g.i + 1 < g.list.length ? 'Next fight' : 'See your score'}</span></button>`;
}

/* ---------- Your team ---------- */
function loadDemo() { Object.assign(app, { logs: [parseLog(demoLog(), 'demo')], demo: true, team: null, error: '' }); pickTeam(); }
// Sides change between maps, so after the first map the team is found by its players.
function pickTeam() {
  app.team ??= app.logs[0]?.teams[0];
  const names = team => log => log.players.filter(p => p.team === team).map(p => p.name), mine = app.logs[0] ? names(app.team)(app.logs[0]) : [];
  app.sides = app.logs.map((log, i) => { const n = t => names(t)(log).filter(x => mine.includes(x)).length; return !i ? app.team : n(log.teams[1]) > n(log.teams[0]) ? log.teams[1] : n(log.teams[0]) ? log.teams[0] : null; });
}
function drawTeam() {
  const maps = app.logs.map((log, i) => ({ log, team: app.sides[i] })).filter(m => m.team), list = rows(addUp(maps.map(m => numbers(m.log, m.team))), maps.length), job = first(list);
  const away = maps.flatMap(m => moments(m.log, m.team).filter(x => x.winner === 1).map(x => { const c = curve(x, WEIGHTS), top = c.reduce((a, s) => s.chance > a.chance ? s : a); return { map: m.log.map, n: x.number, c, top, turn: c.filter(s => s.t >= top.t && s.swing < 0).sort((a, b) => a.swing - b.swing)[0] }; }))
    .filter(x => x.top.chance >= .6 && x.turn).sort((a, b) => b.top.chance - a.top.chance).slice(0, 3);
  const left = app.logs.length - maps.length;
  $('view').innerHTML = `<section class="who"><h1>${app.demo ? 'Demo scrim' : esc(app.team)}</h1><p class="hint">${maps.length} ${maps.length === 1 ? 'map' : 'maps'}, next to ${big(FROM.maps)} real ones.${left ? ` ${left} left out: none of your players were in ${left === 1 ? 'it' : 'them'}.` : ''}</p>
    <div class="row"><button type="button" class="go" data-act="pick"><span>${app.demo ? 'Add your logs' : 'Add more'}</span></button>${app.demo ? '' : `<label class="pick">Our team<select id="team">${app.logs[0].teams.map(t => `<option${t === app.team ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`}</div>${app.error ? `<p class="err" role="alert">${esc(app.error)}</p>` : ''}</section>
  ${job ? `<section class="job"><small>Lowest this time</small><h2>${job.title}</h2><p>${esc(job.todo)}</p><p class="goal"><b>${show(job.id, job.value)}</b>${job.goal === null ? '' : `<i aria-hidden="true">→</i><b class="to">${show(job.id, job.goal)}</b>`}<span>${job.goal === null ? 'Already near the top. Keep it there.' : 'to aim for'}</span></p></section>` : ''}
  <section><h2>These go with winning fights</h2><p class="hint">${maps.length < 3 ? 'One or two maps is little to go on. ' : ''}Look for one that stays low from scrim to scrim.</p>${barsView(list)}</section>
  ${away.length ? `<section><h2>Fights you let go</h2><div class="away">${away.map(x => `<article><h3>${esc(x.map)}, fight ${x.n}</h3>${spark(x.c)}<p>${pct(x.top.chance)}% to win at ${clock(x.top.t)}. Then ${x.turn.kind === 'kill' ? `your ${esc(x.turn.hero)} died` : `they used ${esc(x.turn.hero)}'s ult`}: ${pct(x.turn.chance)}%.</p></article>`).join('')}</div></section>` : ''}
  <p class="hint">Got the comms too? <a href="../room/">Fight Room</a> shows what was said at each turn. Your logs stay on this device.</p>`;
}
function spark(c) {
  const from = c[0].t, span = Math.max(1, c.at(-1).t - from), x = s => (100 * (s.t - from) / span).toFixed(1), y = s => (40 - 40 * s.chance).toFixed(1);
  return `<svg class="spark" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true"><path class="mid" d="M0 20H100"/><path class="run" d="M0 ${y(c[0])}${c.slice(1).map(s => `H${x(s)}V${y(s)}`).join('')}"/></svg>`;
}
async function take(files) {
  const logs = app.demo ? [] : app.logs.slice(), bad = [];
  for (const f of files) try {
    const log = parseLog(await f.text(), f.name);
    if (!log.fights.length) throw new Error('No kills in this log.');
    // The same map can be saved under two names.
    if (logs.some(l => l.map === log.map && l.end === log.end && l.events.length === log.events.length)) continue;
    logs.push(log);
  } catch (e) { bad.push(`${f.name}: ${e.message}`); }
  if (logs.length) { if (app.demo) app.team = null; Object.assign(app, { logs, demo: false }); }
  app.error = bad.join(' '); pickTeam(); app.tab = 'team'; render();
}

const actions = {
  tab(d) { app.tab = d.tab; render(); scrollTo(0, 0); $('nav').querySelector('[aria-current]')?.focus({ preventScroll: true }); },
  slot(d) { const row = app.board[d.side]; row[d.i] = NEXT[row[d.i]]; const p = drawBoard(`[data-side="${d.side}"][data-i="${d.i}"]`); $('live').textContent = `${FIVE[d.side][d.i]} ${SAY[row[d.i]]}. ${p}% to win.`; sound.play(row[d.i] === 'dead' ? d.side === '1' ? 'kill' : 'loss' : row[d.i] === 'ult' ? 'ready' : 'line'); },
  clear() { app.board = app.board.map(s => s.map(() => 'on')); drawBoard('[data-act=clear]'); },
  lock() {
    const g = app.game, truth = answer(g.list[g.i]); g.open = true; g.misses.push(Math.abs(g.guess - truth)); drawGame(); $('view').querySelector('.go').focus({ preventScroll: true });
    $('live').textContent = $('view').querySelector('.verdict .hint').textContent; sound.play('lock');
    if (!still) sweep(truth, g);
  },
  next() { const g = app.game; g.i++; g.open = false; g.guess = 50; drawGame(); if (g.i >= g.list.length) sound.play(average(g.misses) <= 20 ? 'win' : 'defeat'); $('view').querySelector('input, .go').focus({ preventScroll: true }); },
  again() { app.game = null; drawGame(); },
  pick() { $('files').click(); },
  sound(_, el) { el.setAttribute('aria-pressed', sound.toggle()); sound.play('ready'); }
};
function sweep(truth, g) {
  const i = g.i, t0 = performance.now(), box = $('guess'), bar = $('split'), from = g.guess;
  const step = t => { if (!box.isConnected || app.game !== g || g.i !== i) return; const k = Math.min(1, Math.max(0, t - t0) / 700), v = Math.round(from + (truth - from) * (1 - (1 - k) ** 3)); box.firstChild.textContent = v; bar.style.setProperty('--w', v); if (k < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}
document.addEventListener('click', e => { const el = e.target.closest('[data-act]'); if (el) actions[el.dataset.act](el.dataset, el); });
document.addEventListener('input', e => { if (e.target.id === 'slider') { const v = Number(e.target.value); app.game.guess = v; e.target.style.setProperty('--at', `${v}%`); $('guess').firstChild.textContent = v; $('split').style.setProperty('--w', v); } });
document.addEventListener('change', e => { if (e.target.id === 'team') { app.team = e.target.value; pickTeam(); render(); $('team').focus(); } });
$('files').addEventListener('change', e => { take([...e.target.files]); e.target.value = ''; });
for (const type of ['dragover', 'drop']) document.addEventListener(type, e => { if (!e.dataTransfer?.types.includes('Files')) return; e.preventDefault(); if (type === 'drop') take([...e.dataTransfer.files]); });
$('sound').setAttribute('aria-pressed', sound.on);
document.documentElement.style.setProperty('--map', `url("${new URL('../assets/art/map/kingsrow.webp', location.href.split('#')[0])}")`);
loadDemo();
if (TABS.some(([id]) => location.hash === `#${id}`)) app.tab = location.hash.slice(1);
render();
