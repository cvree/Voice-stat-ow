import { parseLog, heroAt } from './log.js';
import { buildCharge } from './charge.js';
import { buildWords } from './words.js';
import { TAGS } from './calls.js';
import { parseTranscript, matchRoster, speakerFromFile } from './import.js';
import { review, findOffset, ultLabel, RULES } from './grade.js';
import { demoLog, demoSegments } from './demo.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const time = s => `${s < 0 ? '-' : ''}${Math.floor(Math.abs(s) / 60)}:${String(Math.floor(Math.abs(s) % 60)).padStart(2, '0')}`;
const MARK = { right: '✓', close: '≈', wrong: '✕', unsure: '?' };
const WORD = { right: 'Right', close: 'Close', wrong: 'Wrong', unsure: "Can't check" };
const COLORS = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#9887ef', '#0aac23', '#eb6263'];
const TABS = [['fights', 'Fights'], ['ults', 'Ult tracking'], ['comms', 'Comms'], ['debrief', 'Debrief'], ['setup', 'Your scrim']];
const rate = (a, b) => b ? `${a} of ${b}` : 'None yet';
const percentOf = (a, b) => b >= RULES.minSample ? ` · ${Math.round(100 * a / b)}%` : '';

const app = { tab: 'fights', fight: 1, hero: null, line: null, only: 'all', maps: [], map: 0, segments: [], slang: '', demo: true, notes: {}, habit: '', audio: new Map(), error: '', files: [] };
let R = null;

function loadDemo() {
  Object.assign(app, { demo: true, segments: demoSegments(), files: [], error: '', notes: {}, habit: '', fight: 4, map: 0, tab: 'fights', slang: '', line: null, hero: null });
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
  render();
}
function compute() {
  const map = app.maps[app.map];
  R = map ? review({ log: map.log, charge: map.charge, words: wordsFor(map.log), segments: app.segments, roster: map.roster, team: map.team, offset: map.offset, edits: map.edits }) : null;
  if (R && !R.fights.some(f => f.number === app.fight)) app.fight = 1;
}
const colorOf = who => COLORS[Math.max(0, [...new Set(app.segments.map(s => app.maps[app.map].roster[s.speaker] || s.speaker))].indexOf(who)) % COLORS.length];
const dot = who => `<i class="dot" style="--c:${colorOf(who)}"></i>`;
const verdict = v => `<span class="v ${v}">${MARK[v]} ${WORD[v]}</span>`;

function render() {
  compute();
  const map = app.maps[app.map];
  $('match').innerHTML = map ? `${app.maps.length > 1 ? `<select data-change="map" aria-label="Map">${app.maps.map((m, i) => `<option value="${i}"${i === app.map ? ' selected' : ''}>${i + 1}. ${esc(m.log.map)}</option>`).join('')}</select>` : `<b>${esc(map.log.map)}</b>`}<span>${esc(R.team)} vs ${esc(R.foe)}</span><span class="num">${R.fights.filter(f => f.won).length}–${R.fights.filter(f => f.won === false).length} in fights</span>${app.demo ? '<span class="tag made">Made-up demo scrim</span>' : ''}` : '';
  $('tabs').innerHTML = TABS.map(([id, label]) => `<button type="button" role="tab" id="tab-${id}" aria-controls="view" aria-selected="${app.tab === id}" tabindex="${app.tab === id ? 0 : -1}" data-act="tab" data-tab="${id}">${label}</button>`).join('');
  $('view').setAttribute('aria-labelledby', `tab-${app.tab}`);
  $('answers').hidden = !R || app.tab === 'setup';
  if (R) $('answers').innerHTML = answers();
  $('view').innerHTML = app.tab === 'setup' || !R ? setupView() : { fights: fightsView, ults: ultsView, comms: commsView, debrief: debriefView }[app.tab]();
}

function answers() {
  const top = R.ults.trackers[0], planned = R.plans.filter(p => p.planned), judged = planned.filter(p => p.followed !== null), kept = judged.filter(p => p.followed);
  const warned = R.ults.uses.filter(u => u.warned).length;
  const cell = (tab, q, a, d) => `<button type="button" data-act="tab" data-tab="${tab}"><span class="q">${q}</span><span class="a num">${a}</span><span class="d">${d}</span></button>`;
  return cell('ults', top ? `Did ${esc(top.who)} track ults right?` : 'Were enemy ults tracked?', top?.graded ? `${top.right} of ${top.graded} <small>calls right${percentOf(top.right, top.graded)}</small>` : 'No calls', top?.averageMiss != null ? `Off by ${Math.round(top.averageMiss)} points on average when giving a %` : 'No % calls to measure')
    + cell('ults', 'Were we warned?', `${warned} of ${R.ults.uses.length} <small>enemy ults</small>`, 'Called since the last fight')
    + cell('fights', 'Did we have a plan?', `${planned.length} of ${R.plans.length} <small>fights</small>`, callerLine())
    + cell('fights', 'Did we follow it?', judged.length ? `${kept.length} of ${judged.length} <small>plans</small>` : 'No plans', kept.length ? `Won ${kept.filter(p => p.won).length} of the ${kept.length} we followed` : 'No plan to check');
}
function callerLine() {
  const n = {};
  for (const p of R.plans) if (p.caller) n[p.caller] = (n[p.caller] || 0) + 1;
  const best = Object.entries(n).sort((a, b) => b[1] - a[1])[0];
  return best ? `${esc(best[0])} started ${best[1]} of them` : 'Nobody called one';
}

/* ---------- Fights ---------- */
function fightsView() {
  if (!R.fights.length) return '<p class="empty">No kills in this log, so there are no fights to review.</p>';
  const f = R.fights.find(x => x.number === app.fight), p = R.plans.find(x => x.fight === app.fight);
  return `<div class="strip" role="group" aria-label="Fights">${R.fights.map((x, i) => {
    const plan = R.plans[i];
    return `<button type="button" data-act="fight" data-fight="${x.number}" aria-pressed="${x.number === app.fight}"><b>${x.number} <span class="v ${x.won === null ? 'na' : x.won ? 'yes' : 'no'}">${x.won === null ? 'Even' : x.won ? 'Won' : 'Lost'}</span></b>${plan.planned ? plan.followed === null ? 'Plan called' : plan.followed ? 'Plan followed' : 'Plan not followed' : 'No plan'}</button>`;
  }).join('')}</div>
  <div class="grid two"><section class="panel"><header><h2>Fight ${f.number}</h2><p>${stageOf(f)}${time(f.start)} to ${time(f.end)} · we lost ${f.ourDeaths}, they lost ${f.theirDeaths} · ults up at the start: us ${p.ready.ours}, them ${p.ready.theirs}</p></header>${lanes(f)}${transcript(f, p)}</section>${planCard(f, p)}</div>`;
}

function stageOf(f) {
  const { log } = app.maps[app.map];
  if (log.mode !== 'Control') return '';
  const round = log.rounds.findLast(r => r.at <= f.start), before = R.fights.some(x => x.number < f.number && x.start >= (round?.at ?? 0));
  const held = log.events.findLast(e => e.type === 'objective_captured' && e.at < f.start && e.at >= (round?.at ?? 0));
  return `Round ${f.round}, ${!before ? 'first fight' : !held ? 'point open' : held.team === R.team ? 'we held the point' : 'they held the point'} · `;
}
function spanOf(f, p) {
  const first = R.calls.find(c => p.setup.includes(c.id));
  const from = Math.max(f.setupStart, Math.min(first?.start ?? Infinity, f.start - 12) - 1);
  return [from, f.end + 10];
}
function pack(items) {
  const rows = [];
  for (const it of items) {
    let r = rows.findIndex(end => end + .6 < it.a);
    if (r < 0) r = rows.push(0) - 1;
    rows[r] = it.b; it.row = r;
  }
  return Math.max(1, rows.length);
}
function lanes(f) {
  const p = R.plans.find(x => x.fight === f.number), [a, b] = spanOf(f, p), x = s => 100 * (s - a) / (b - a);
  const inside = c => c.end > a && c.start < b && !c.skipped;
  const who = R.comms.people.map(q => q.who);
  const marks = (items, color) => {
    for (const it of items) { it.x = x(it.at); it.flip = it.x > 78; const w = it.label.length * 1.05 + 2; it.a = it.flip ? it.x - w : it.x; it.b = it.flip ? it.x : it.x + w; }
    items.sort((m, n) => m.a - n.a);
    const rows = pack(items);
    return `<div class="lane marks" style="--h:${rows * 18}px">${items.map(it => `<span class="mark${it.flip ? ' flip' : ''}" style="left:${it.x}%;top:${it.row * 18}px;--m:${color(it)}">${esc(it.label)}</span>`).join('')}</div>`;
  };
  const { log } = app.maps[app.map];
  const kills = team => log.events.filter(e => e.type === 'kill' && e.victim.team === team && e.at >= a && e.at <= b).map(e => ({ at: e.at, label: e.victim.hero }));
  const ults = team => log.events.filter(e => e.type === 'ultimate_start' && !e.copied && e.team === team && e.at >= a && e.at <= b).map(e => ({ at: e.at, label: ultLabel(e.hero) }));
  return `<div class="lanes" tabindex="0" role="group" aria-label="Who spoke when, with kills and ults"><div>
    ${who.map(w => `<span class="who">${dot(w)}${esc(w)}</span><div class="lane"><span class="zone" style="left:${x(f.start)}%;width:${x(f.end) - x(f.start)}%"></span>${R.calls.filter(c => c.who === w && inside(c)).map(c => `<button type="button" class="say${app.line === c.id ? ' on' : ''}" style="--c:${colorOf(w)};left:${x(Math.max(a, c.start))}%;width:${100 * (Math.min(b, c.end) - Math.max(a, c.start)) / (b - a)}%" data-act="line" data-line="${c.id}" data-tip="${esc(`${time(c.start)} ${c.who}|${c.text}`)}" aria-label="${esc(`${time(c.start)} ${c.who}: ${c.text}`)}"></button>`).join('')}</div>`).join('')}
    <span class="who">Our ults</span>${marks(ults(R.team), () => 'var(--good)')}
    <span class="who">Their ults</span>${marks(ults(R.foe), () => 'var(--bad)')}
    <span class="who">They lost</span>${marks(kills(R.foe), () => 'var(--good)')}
    <span class="who">We lost</span>${marks(kills(R.team), () => 'var(--bad)')}
    <div class="axis"><time>${time(a)}</time><time>first kill ${time(f.start)}</time><time>${time(b)}</time></div></div></div>`;
}
function lineRow(c) {
  const claims = R.ults.claims.filter(x => x.call === c.id), result = R.results.filter(x => x.call === c.id);
  const sided = c.claims.length > 0;
  return `<li class="line${app.line === c.id ? ' on' : ''}${c.skipped ? ' cut' : ''}" id="line-${c.id}"><time>${time(c.start)}</time><span>${dot(c.who)} ${esc(c.who)}</span><button type="button" class="words" data-act="line" data-line="${c.id}">${esc(c.text)}</button>
    <span class="tags">${[...c.tags].map(t => `<span class="tag">${TAGS[t]}</span>`).join('')}${c.tags.size || c.skipped ? `<button type="button" class="fix" data-act="skip" data-line="${c.id}">${c.skipped ? 'Put back' : 'Not a call'}</button>` : ''}${sided && !c.skipped ? `<button type="button" class="fix" data-act="side" data-line="${c.id}">Swap side</button>` : ''}</span>
    ${c.skipped ? '' : claims.map(x => `<span class="check">${verdict(x.verdict)} ${x.side === 'theirs' ? 'Their' : 'Our'} ${esc(ultLabel(x.hero))}: ${esc(x.note)}</span>`).join('') + result.map(x => `<span class="check"><span class="v ${x.worked ? 'yes' : 'no'}">${x.worked ? '✓ Worked' : '✕ Did not work'}</span> ${esc(x.note)}</span>`).join('')}</li>`;
}
function transcript(f, p) {
  const [, b] = spanOf(f, p);
  const before = R.calls.filter(c => p.setup.includes(c.id) || c.skipped && c.fight === f.number && c.phase === 'setup');
  const during = R.calls.filter(c => c.start >= f.start - 1 && c.start <= b && c.planFor !== f.number + 1 && c.fight === f.number && !before.includes(c));
  const group = (label, list) => list.length ? `<li class="divide">${label}</li>${list.map(lineRow).join('')}` : '';
  return `<ul class="lines">${group('Before the first kill', before) || '<li class="divide">Nobody spoke before the first kill</li>'}${group('Fight and reset', during)}</ul>`;
}
function planCard(f, p) {
  const head = !p.planned ? 'No plan was called.' : p.followed === null ? `${p.caller} called a plan.` : p.followed ? `${p.caller}'s plan was followed.` : `${p.caller}'s plan was not followed.`;
  return `<section class="panel plan"><p class="verdict">${esc(head)} ${f.won === null ? 'The fight was even.' : f.won ? 'We won.' : 'We lost.'}</p>
    ${p.jobs.length ? `<h3>Was it done? ${p.doneJobs} of ${p.gradable}</h3><ul class="jobs">${p.jobs.map(j => `<li><span class="v ${j.done === null ? 'na' : j.done ? 'yes' : 'no'}">${j.done === null ? '–' : j.done ? '✓' : '✕'}</span><span>${esc(j.label)}<small>${esc(j.note)}</small></span><span class="soft">${esc(j.who)}</span></li>`).join('')}</ul>` : ''}
    <h3>Said before the fight: ${p.ticked} of ${p.steps.length}</h3><ul class="steps">${p.steps.map(s => `<li><span class="v ${s.done ? 'yes' : 'na'}">${s.done ? '✓' : '–'}</span><span${s.done ? '' : ' class="soft"'}>${s.label}${s.text ? `<q>${esc(s.text)}</q>` : ''}</span><span class="soft">${esc(s.who || 'Not said')}</span></li>`).join('')}</ul></section>`;
}

/* ---------- Ult tracking ---------- */
function ultsView() {
  const { log, charge } = app.maps[app.map];
  const claims = R.ults.claims.filter(c => c.side === 'theirs');
  const heroes = [...new Set(charge.cycles.filter(c => c.team === R.foe).map(c => c.hero))];
  if (!heroes.includes(app.hero)) app.hero = heroes.toSorted((a, b) => claims.filter(c => c.hero === b && c.state === 'percent').length - claims.filter(c => c.hero === a && c.state === 'percent').length)[0];
  const list = claims.filter(c => app.only === 'all' || c.verdict === app.only);
  const { check } = R.ults, missed = R.ults.uses.filter(u => !u.warned).sort((a, b) => b.deaths - a.deaths || a.at - b.at);
  return `<section class="panel"><header><h2>What they had, and what we said they had</h2><p>${log.hasDamage ? 'Charge rebuilt from the scrim log' : 'This log has no damage or healing rows, so only ready times can be checked'}</p></header>
    <div class="picks" role="group" aria-label="Enemy hero">${heroes.map(h => `<button type="button" data-act="hero" data-hero="${esc(h)}" aria-pressed="${h === app.hero}">${esc(h)}</button>`).join('')}</div>${chart(app.hero, claims.filter(c => c.hero === app.hero))}
    <div class="legend"><span><svg width="22" height="8" aria-hidden="true"><path d="M0 4h22" stroke="#c9f568" stroke-width="2"/></svg>Real charge</span><span>${verdict('right')} within ${RULES.percentRight} points</span><span>${verdict('close')} within ${RULES.percentClose}</span><span>${verdict('wrong')}</span></div></section>
  <div class="grid half"><section class="panel"><header><h2>Who tracks best</h2></header>${R.ults.trackers.length ? `<div class="scroll"><table><thead><tr><th>Player</th><th class="r">Right</th><th class="r">Close</th><th class="r">Wrong</th><th class="r">Average miss</th><th>Leans</th><th class="r">First to warn</th></tr></thead><tbody>${R.ults.trackers.map(t => `<tr><td>${dot(t.who)}${esc(t.who)}</td><td class="r num">${rate(t.right, t.graded)}</td><td class="r num">${t.close}</td><td class="r num">${t.wrong}</td><td class="r num">${t.averageMiss === null ? '–' : `${Math.round(t.averageMiss)} points`}</td><td>${t.percentCalls < RULES.minSample ? '–' : Math.abs(t.bias) < 3 ? 'Neither way' : t.bias > 0 ? `${Math.round(t.bias)} high` : `${Math.round(-t.bias)} low`}</td><td class="r num">${t.first}</td></tr>`).join('')}</tbody></table></div>` : '<p class="soft">No enemy ult calls were found.</p>'}
    ${check.n ? `<p class="soft" style="margin-top:14px;font-size:13px">Chart check: when players read out their own %, the rebuilt charge was ${check.error.toFixed(0)} points away on average (${check.n} ${check.n === 1 ? 'call' : 'calls'}).</p>` : ''}</section>
  <section class="panel"><header><h2>Ults nobody warned about</h2><p>${missed.length} of ${R.ults.uses.length}</p></header>${missed.length ? `<div class="scroll"><table><thead><tr><th>Time</th><th>Ult</th><th class="r">We lost in 8s</th><th></th></tr></thead><tbody>${missed.map(u => `<tr><td class="t">${time(u.at)}</td><td>${esc(ultLabel(u.hero))}</td><td class="r num">${u.deaths}</td><td>${u.fight ? `<button type="button" class="fix soft" data-act="open" data-fight="${u.fight}"><u>Fight ${u.fight}</u></button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<p class="soft">Every enemy ult was called ahead of time.</p>'}</section></div>
  <section class="panel"><header><h2>Every enemy ult call</h2><div class="picks" style="margin:0" role="group" aria-label="Show">${['all', 'right', 'close', 'wrong', 'unsure'].map(v => `<button type="button" data-act="only" data-only="${v}" aria-pressed="${app.only === v}">${v === 'all' ? 'All' : WORD[v]} ${v === 'all' ? claims.length : claims.filter(c => c.verdict === v).length}</button>`).join('')}</div></header>
    <div class="scroll"><table class="calls"><thead><tr><th>Time</th><th>Who</th><th>Said</th><th>Ult</th><th>Result</th><th>What the log shows</th></tr></thead><tbody>${list.map(c => `<tr><td class="t">${time(c.at)}</td><td>${dot(c.who)}${esc(c.who)}</td><td>${esc(c.text)}</td><td>${esc(ultLabel(c.hero))}</td><td>${verdict(c.verdict)}</td><td>${esc(c.note)}</td></tr>`).join('')}</tbody></table></div></section>`;
}
function chart(hero, claims) {
  const { log, charge } = app.maps[app.map];
  const W = 1200, H = 300, L = 44, T = 22, B = 34, end = log.end;
  const x = at => L + (W - L - 14) * at / end, y = v => T + (H - T - B) * (1 - v / 100);
  const lines = [];
  for (const c of charge.cycles.filter(c => c.hero === hero && c.team === R.foe)) {
    const wall = t => { const s = log.clock.segments.findLast(s => s.t0 <= t && s.t1 > s.t0) || log.clock.segments[0]; return t + s.offset; };
    const stop = c.used ?? c.end ?? log.events[log.events.length - 1].t;
    let points = [], basis = null;
    for (let t = c.t0; ; t = Math.min(stop, t + 3)) {
      const s = charge.at(c.player, Math.min(t, stop - .01));
      if (s && s.pct !== null) { points.push([x(wall(t)), y(s.pct)]); if (s.basis !== 'log') basis = s.basis; }
      if (t >= stop) break;
    }
    if (points.length > 1) lines.push(`<path d="M${points.map(p => p.map(n => n.toFixed(1)).join(' ')).join('L')}" fill="none" stroke="#c9f568" stroke-width="2" stroke-linejoin="round"${basis === 'estimated' ? ' stroke-dasharray="3 5" opacity=".6"' : basis === 'time only' ? ' stroke-dasharray="8 5"' : ''}/>`);
    if (c.used !== null) lines.push(`<g><path d="M${x(wall(c.used))} ${y(100)}V${y(0)}" stroke="#c9f568" stroke-width="2"/><text x="${x(wall(c.used))}" y="14" text-anchor="middle" style="fill:#c9f568">Used</text></g>`);
  }
  const said = c => c.state === 'percent' ? c.value : c.state === 'ready' || c.state === 'next' ? 100 : c.state === 'absent' || c.state === 'used' ? 0 : 85;
  const tone = { right: '#4cc764', close: '#f0b429', wrong: '#ff7a70', unsure: '#b0bcaf' };
  const dots = claims.map(c => {
    const cx = x(c.at), cy = y(said(c)), ty = c.truth == null ? null : y(c.truth);
    const shape = c.verdict === 'wrong' ? `<path d="M${cx - 5} ${cy - 5}l10 10m0-10l-10 10" stroke="${tone.wrong}" stroke-width="3" stroke-linecap="round"/>` : c.verdict === 'close' ? `<rect x="${cx - 5}" y="${cy - 5}" width="10" height="10" transform="rotate(45 ${cx} ${cy})" fill="${tone.close}" stroke="#171e19" stroke-width="2"/>` : `<circle cx="${cx}" cy="${cy}" r="6" fill="${tone[c.verdict]}" stroke="#171e19" stroke-width="2"/>`;
    return `<g class="hit" tabindex="0" role="img" data-tip="${esc(`${time(c.at)} ${c.who}: ${WORD[c.verdict]}|${c.text}|${c.note}`)}" aria-label="${esc(`${time(c.at)} ${c.who} said ${c.text}. ${WORD[c.verdict]}. ${c.note}`)}">${ty !== null && Math.abs(ty - cy) > 7 && c.state === 'percent' ? `<path d="M${cx} ${cy}V${ty}" stroke="${tone[c.verdict]}" stroke-width="2"/>` : ''}<circle cx="${cx}" cy="${cy}" r="14" fill="transparent"/>${shape}</g>`;
  });
  return `<div class="chart" tabindex="0" role="group" aria-label="${esc(hero)} ultimate charge over the map"><svg viewBox="0 0 ${W} ${H}">
    ${R.fights.map(f => `<rect x="${x(f.start)}" y="${T}" width="${Math.max(3, x(f.end) - x(f.start))}" height="${H - T - B}" fill="#fff" opacity=".055"/><text x="${(x(f.start) + x(f.end)) / 2}" y="${H - 14}" text-anchor="middle">${f.number}</text>`).join('')}<text x="${L - 8}" y="${H - 14}" text-anchor="end">Fight</text>
    ${[0, 50, 100].map(v => `<path d="M${L} ${y(v)}H${W - 14}" stroke="#2f3b31"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${v}%</text>`).join('')}${lines.join('')}${dots.join('')}</svg></div>`;
}

/* ---------- Comms ---------- */
function commsView() {
  const { people, buried, orders, answered, total } = R.comms;
  if (!people.length) return '<p class="empty">No voice lines land on this map. Check the timing under Your scrim.</p>';
  const tags = Object.keys(TAGS).filter(t => people.some(p => p.mix[t])), most = Math.max(1, ...people.flatMap(p => Object.values(p.mix)));
  const kinds = [['target', 'Targets', 'the hero died within 8s'], ['engage', 'Go calls', 'we got the next kill'], ['reset', 'Resets', 'nobody else died']];
  const by = (who, kind) => { const l = R.results.filter(r => r.who === who && r.kind === kind); return l.length ? `${l.filter(r => r.worked).length} of ${l.length}` : '–'; };
  const plans = who => { const l = R.plans.filter(p => p.caller === who && p.won !== null); return l.length ? `${l.filter(p => p.won).length} of ${l.length}` : '–'; };
  const box = (kept, won) => R.plans.filter(p => (kept === null ? !p.planned : p.planned && p.followed === kept) && p.won === won).length;
  const cell = (kept, won) => `<div class="c"><b class="num">${box(kept, won)}</b><span class="soft">${won ? 'won' : 'lost'}</span></div>`;
  const moments = [];
  for (const b of buried) { const m = moments.findLast(x => b.call.start < x.end + 1); if (m) { m.end = Math.max(m.end, b.call.end); m.calls.push(b.call); } else moments.push({ end: b.call.end, calls: [b.call] }); }
  return `<section class="panel"><header><h2>Who called it, and did it work?</h2><p>It worked if: ${kinds.map(k => `${k[1].toLowerCase()}, ${k[2]}`).join('; ')}</p></header><div class="scroll"><table><thead><tr><th>Player</th><th class="r">Fight plans won</th>${kinds.map(k => `<th class="r">${k[1]}</th>`).join('')}</tr></thead><tbody>${people.map(p => `<tr><td>${dot(p.who)}${esc(p.who)} <span class="soft">${esc(p.hero || '')}</span></td><td class="r num">${plans(p.who)}</td>${kinds.map(k => `<td class="r num">${by(p.who, k[0])}</td>`).join('')}</tr>`).join('')}</tbody></table></div></section>
  <div class="grid half"><section class="panel"><header><h2>Plans against results</h2></header><div class="matrix"><span></span><span class="h">Won</span><span class="h">Lost</span><span class="h">Followed</span>${cell(true, true)}${cell(true, false)}<span class="h">Not followed</span>${cell(false, true)}${cell(false, false)}<span class="h">No plan</span>${cell(null, true)}${cell(null, false)}</div></section>
  <section class="panel"><header><h2>Talk time</h2><p>${Math.round(total)}s of speech</p></header><div class="share" role="img" aria-label="${esc(people.map(p => `${p.who} ${Math.round(100 * p.share)}%`).join(', '))}">${people.map(p => `<i style="--c:${colorOf(p.who)};flex:${p.share}" data-tip="${esc(`${p.who}|${Math.round(100 * p.share)}% of talk time, ${p.calls} lines`)}"></i>`).join('')}</div><div class="legend">${people.map(p => `<span>${dot(p.who)}${esc(p.who)} <b class="num">${Math.round(100 * p.share)}%</b></span>`).join('')}</div>
    <h3 style="margin-top:22px">Someone answered</h3><p class="soft">${answered} of ${orders} go, reset and ult plan calls got a yes from a teammate within ${RULES.confirmWindow} seconds.</p></section></div>
  <section class="panel mix"><header><h2>What each player calls</h2><p>Number of lines. One line can count twice.</p></header><div class="scroll"><table><thead><tr><th>Player</th>${tags.map(t => `<th>${TAGS[t]}</th>`).join('')}</tr></thead><tbody>${people.map(p => `<tr><td>${dot(p.who)}${esc(p.who)}</td>${tags.map(t => `<td class="cell num"><span style="--k:${(p.mix[t] || 0) / most}">${p.mix[t] || ''}</span></td>`).join('')}</tr>`).join('')}</tbody></table></div></section>
  <section class="panel"><header><h2>Calls that got talked over</h2></header>${moments.length ? moments.map(m => `<ul class="lines" style="margin-top:0">${m.calls.map(c => `<li class="line"><time>${time(c.start)}</time><span>${dot(c.who)} ${esc(c.who)}</span><span>${esc(c.text)}</span><button type="button" class="fix" data-act="open" data-fight="${c.fight || 1}">Fight ${c.fight || '–'}</button></li>`).join('')}</ul>`).join('') : '<p class="soft">No important call was buried under another voice.</p>'}</section>`;
}

/* ---------- Debrief ---------- */
function debriefView() {
  return `<section class="review">${R.debrief.map(d => `<article class="panel moment" style="margin:0"><button type="button" class="quiet" data-act="open" data-fight="${d.fight}">Fight ${d.fight}</button><div><h3>${esc(d.title)}</h3><p class="soft">${esc(d.why)}</p><p class="ask">${esc(d.ask)}</p></div><label>What we decided<textarea rows="3" maxlength="1000" data-change="note" data-fight="${d.fight}">${esc(app.notes[d.fight] || '')}</textarea></label></article>`).join('') || '<p class="empty">Nothing stood out on this map.</p>'}</section>
  <section class="panel" style="margin-top:16px"><label>One habit for next scrim<input type="text" maxlength="200" data-change="habit" value="${esc(app.habit)}" placeholder="Bell says their ults before every fight"></label><div class="actions">${self === top ? `<button type="button" class="go" data-act="export">Download the review</button>` : ''}<button type="button" class="quiet" data-act="copy">Copy for Discord</button></div></section>`;
}
function summary() {
  const { log } = app.maps[app.map], a = [];
  const planned = R.plans.filter(p => p.planned), judged = planned.filter(p => p.followed !== null);
  a.push(`**${log.map}: ${R.team} vs ${R.foe}**${app.demo ? ' (made-up demo scrim)' : ''}`, `Fights won: ${R.fights.filter(f => f.won).length} of ${R.fights.length}`,
    `Plan called: ${planned.length} of ${R.plans.length} fights. Followed: ${judged.filter(p => p.followed).length} of ${judged.length}.`, `Enemy ults called ahead: ${R.ults.uses.filter(u => u.warned).length} of ${R.ults.uses.length}`);
  for (const t of R.ults.trackers) a.push(`${t.who} ult tracking: ${t.right} of ${t.graded} right${t.averageMiss === null ? '' : `, ${Math.round(t.averageMiss)} points off on % calls`}`);
  a.push('');
  for (const d of R.debrief) a.push(`Fight ${d.fight}: ${d.title}. ${d.why} ${d.ask}${app.notes[d.fight]?.trim() ? `\n> ${app.notes[d.fight].trim().replace(/\n/g, '\n> ')}` : ''}`);
  if (app.habit.trim()) a.push('', `Next scrim: ${app.habit.trim()}`);
  return a.join('\n') + '\n';
}

/* ---------- Setup ---------- */
function setupView() {
  const map = app.maps[app.map], speakers = [...new Set(app.segments.map(s => s.speaker))], mine = !app.demo;
  return `<div class="grid two"><section class="panel"><div class="drop" id="drop"><h2>Drop your scrim here</h2><p>The ScrimTime log from Documents/Overwatch/Workshop, and the transcript of your comms (JSON, SRT or VTT). Add the voice files too if you want to play lines back. Files are read in this tab and never uploaded.</p><button type="button" class="go" data-act="pick">Choose files</button></div>${app.error ? `<p class="err" role="alert">${esc(app.error)}</p>` : ''}
    ${app.files.length ? `<ul class="files" style="margin-top:16px">${app.files.map(f => `<li><span>${esc(f.name)}</span><span class="soft">${esc(f.note)}</span></li>`).join('')}</ul>` : ''}
    ${mine ? `<div class="actions"><button type="button" class="quiet" data-act="demo">Back to the demo scrim</button>${R && app.segments.length ? '<button type="button" class="go" data-act="tab" data-tab="fights">Open the review</button>' : ''}</div>` : ''}</section>
  <section class="panel"><header><h2>Getting the files</h2></header><ol class="how"><li><b>Log</b>In Overwatch, turn on Gameplay → Workshop Inspector Log File. Host with ScrimTime (DKEEH) and switch on its damage and healing logging.</li><li><b>Voice</b>Everyone agrees to be recorded. Record with the Craig bot in Discord and download multi-track FLAC.</li><li><b>Transcript</b>Run <code>python tools/transcribe.py craig.zip</code> and drop the file it writes here.</li></ol></section></div>
  ${mine && map ? `<section class="panel" style="margin-top:16px"><header><h2>Check the match-up</h2></header><div class="roster"><label>Our team<select data-change="team">${map.log.teams.map(t => `<option${t === map.team ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>${speakers.map(s => `<label>${esc(s)}<select data-change="roster" data-speaker="${esc(s)}"><option value="">Not in the game</option>${map.log.players.map(p => `<option value="${esc(p.name)}"${map.roster[s] === p.name ? ' selected' : ''}>${esc(p.name)} (${esc(heroAt(map.log, p.name, map.log.end))})</option>`).join('')}</select></label>`).join('')}</div></section>` : ''}
  ${map && app.segments.length ? `<section class="panel" style="margin-top:16px"><header><h2>Line up voice and game</h2></header><div class="grid half"><div><label>Seconds to add to the voice recording<input type="number" step="0.5" data-change="offset" value="${map.offset}"></label><p class="soft" style="margin-top:10px">${map.sync?.manual ? 'Set by hand.' : map.sync?.strength >= 2 ? 'Found by matching the heroes and ults you named with the kills and ults in the log.' : '<span class="v wrong">Not a clear match.</span> Pick a kill you remember, find the line where someone called it, and set the difference.'}</p><div class="actions"><button type="button" class="quiet" data-act="sync">Find it again</button></div></div><label>Team words, one per line<textarea rows="4" data-change="slang" placeholder="doggo = Winston&#10;party = Lúcio ult">${esc(app.slang)}</textarea></label></div></section>` : ''}`;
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
        next.segments.push(...t.segments); next.files.push({ name: file.name, note: `${t.segments.length} lines` });
      }
    } catch (e) { problems.push(`${file.name}: ${e instanceof SyntaxError ? 'This file is damaged or not real JSON.' : e.message}`); }
  }
  if (next.files.length) {
    next.maps.sort((a, b) => a.log.filename.localeCompare(b.log.filename));
    if (fresh) Object.assign(app, { notes: {}, habit: '', map: 0, fight: 1, line: null });
    Object.assign(app, next, { demo: false });
  }
  app.error = problems.join(' ');
  app.tab = 'setup';
  settle();
}

const player = new Audio();
let playing = null, stopAt = 0;
player.addEventListener('timeupdate', () => { if (player.currentTime >= stopAt) player.pause(); });
function play(c) {
  const file = app.audio.get(c.speaker);
  if (!file) return;
  if (playing?.speaker !== c.speaker) { if (playing) URL.revokeObjectURL(playing.url); playing = { speaker: c.speaker, url: URL.createObjectURL(file) }; player.src = playing.url; }
  const from = c.start - app.maps[app.map].offset;
  stopAt = from + (c.end - c.start) + .4;
  player.currentTime = Math.max(0, from - .3);
  player.play().catch(() => {});
}

function redraw(selector) { render(); (selector && document.querySelector(selector) || $('view')).focus({ preventScroll: true }); }
const actions = {
  tab(d) { app.tab = d.tab; redraw(`#tab-${d.tab}`); },
  fight(d) { app.fight = Number(d.fight); app.line = null; redraw(`[data-act=fight][data-fight="${d.fight}"]`); },
  open(d) { app.fight = Number(d.fight); app.tab = 'fights'; app.line = null; redraw(`[data-act=fight][data-fight="${d.fight}"]`); window.scrollTo({ top: 0 }); },
  hero(d) { app.hero = d.hero; redraw(`[data-act=hero][data-hero="${CSS.escape(d.hero)}"]`); },
  only(d) { app.only = d.only; redraw(`[data-act=only][data-only="${d.only}"]`); },
  line(d, el) { app.line = d.line; const c = R.calls.find(x => x.id === d.line); play(c); const inLane = el.classList.contains('say'); redraw(inLane ? `.say[data-line="${d.line}"]` : `.words[data-line="${d.line}"]`); if (inLane) $(`line-${d.line}`)?.scrollIntoView({ block: 'nearest' }); },
  skip(d) { const e = app.maps[app.map].edits; e[d.line] = { ...e[d.line], skip: !e[d.line]?.skip }; redraw(`.fix[data-act=skip][data-line="${d.line}"]`); },
  side(d) { const e = app.maps[app.map].edits, c = R.calls.find(x => x.id === d.line); e[d.line] = { ...e[d.line], side: c.claims[0].side === 'theirs' ? 'ours' : 'theirs' }; redraw(`.fix[data-act=side][data-line="${d.line}"]`); },
  pick() { $('files').click(); },
  demo() { app.audio = new Map(); loadDemo(); },
  sync() { app.maps[app.map].sync = null; settle(); },
  export() { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([summary()], { type: 'text/markdown' })); a.download = 'voice-stat-review.md'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); },
  copy(_, el) { navigator.clipboard?.writeText(summary()).then(() => { el.textContent = 'Copied'; }, () => { el.textContent = 'Copying is blocked here'; }); }
};
const changes = {
  map(el) { app.map = Number(el.value); app.fight = 1; app.line = null; render(); },
  note(el) { app.notes[el.dataset.fight] = el.value; }, habit(el) { app.habit = el.value; },
  team(el) { app.maps[app.map].team = el.value; render(); }, roster(el) { app.maps[app.map].roster[el.dataset.speaker] = el.value || null; render(); },
  offset(el) { const m = app.maps[app.map]; m.offset = Number(el.value) || 0; m.sync = { manual: true }; render(); },
  slang(el) { app.slang = el.value; render(); }
};
document.addEventListener('click', e => { const el = e.target.closest('[data-act]'); if (el) actions[el.dataset.act](el.dataset, el); });
document.addEventListener('change', e => { const el = e.target.closest('[data-change]'); if (el) changes[el.dataset.change](el); });
document.addEventListener('input', e => { const k = e.target.dataset?.change; if (k === 'note' || k === 'habit') changes[k](e.target); });
$('files').addEventListener('change', e => { take([...e.target.files]); e.target.value = ''; });
$('tabs').addEventListener('keydown', e => {
  const i = TABS.findIndex(t => t[0] === app.tab), step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
  if (step) { e.preventDefault(); actions.tab({ tab: TABS[(i + step + TABS.length) % TABS.length][0] }); }
});
for (const type of ['dragover', 'drop', 'dragleave']) document.addEventListener(type, e => {
  if (!e.dataTransfer?.types.includes('Files')) return;
  e.preventDefault(); $('drop')?.classList.toggle('over', type === 'dragover');
  if (type === 'drop') take([...e.dataTransfer.files]);
});
function tip(el, x, y) {
  const t = $('tip');
  if (!el) { t.hidden = true; return; }
  const [head, ...rest] = el.dataset.tip.split('|');
  t.innerHTML = `<b>${esc(head)}</b>${rest.map(esc).join('<br>')}`; t.hidden = false;
  t.style.left = `${Math.max(8, Math.min(innerWidth - t.offsetWidth - 8, x + 12))}px`; t.style.top = `${y + 16 + t.offsetHeight > innerHeight ? y - t.offsetHeight - 12 : y + 16}px`;
}
document.addEventListener('pointermove', e => tip(e.target.closest?.('[data-tip]'), e.clientX, e.clientY));
document.addEventListener('focusin', e => { const el = e.target.closest?.('.hit[data-tip]'); if (el) { const b = el.getBoundingClientRect(); tip(el, b.right, b.top); } });
document.addEventListener('focusout', () => tip(null));
document.addEventListener('keydown', e => { if (e.key === 'Escape') tip(null); });

loadDemo();
