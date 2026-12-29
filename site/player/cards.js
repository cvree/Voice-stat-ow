// The cards both sides see: the player on their own page, and the one coach they picked, read-only.
import { cut as cutOut } from '../room/art.js';
import { summary } from '../ready/summary.js';

// Pictures and links are written from the player page's folder, wherever the page that shows them is.
const HERE = new URL('./', import.meta.url), at = path => new URL(path, HERE).href;
export const cut = hero => { const src = cutOut(hero); return src && at(src); };
export const $ = id => document.getElementById(id);
export const el = (tag, className = '', ...inside) => { const e = document.createElement(tag); if (className) e.className = className; e.append(...inside.filter(x => x !== null && x !== undefined && x !== false && x !== '')); return e; };
export const plate = (className, label, act) => { const b = el('button', className, el('span', '', label)); b.type = 'button'; b.addEventListener('click', act); return b; };
export const link = (className, label, href) => { const a = el('a', className, el('span', '', label)); a.href = at(href); return a; };
export const img = (src, className = '') => { const i = el('img', className); i.src = src; i.alt = ''; i.decoding = 'async'; i.loading = 'lazy'; return i; };
export const kicker = (text, tone = '') => el('p', `kicker ${tone}`, text);
export const bigTitle = text => { const at = text.lastIndexOf(' '); return at < 0 ? [text] : [text.slice(0, at + 1), el('span', '', text.slice(at + 1))]; };

/* ---------- Everything else that is counted ---------- */
const FEW = matchMedia('(min-width: 900px)').matches ? 8 : 6, more = { comms: false, play: false };
// A number is a button when its lines are at hand, and just a number on the coach's side.
const box = (act, className, ...inside) => { const b = el(act ? 'button' : 'div', className, ...inside); if (act) { b.type = 'button'; b.addEventListener('click', act); } return b; };
export const fold = () => { more.comms = more.play = false; };
function small(x, show) {
  if (!x.n) return el('li', 'bit empty', el('h3', '', x.title), el('p', '', 'No chances yet'));
  const b = box(show && (() => show(x)), 'face', el('span', 'name', x.title), el('span', 'num', el('b', '', String(x.hit)), ` of ${x.n}`),
    el('span', 'bars', ...x.trend.map(t => { const i = el('i', t.share === null ? 'gap' : ''); i.style.setProperty('--h', t.share ?? 0); return i; })),
    el('small', '', x.seconds !== null ? `Usually ${x.seconds.toFixed(1)} s` : x.better === 'less' ? 'Fewer is better' : ''));
  if (show) b.setAttribute('aria-label', `${x.title} ${x.hit} of ${x.n}.${x.better === 'less' ? ' Fewer is better.' : ''} Map by map: ${x.trend.map(t => t.n ? `${t.hit} of ${t.n}` : 'none').join(', ')}. See them`);
  return el('li', `bit ${x.better === 'less' ? 'less' : ''}`, b);
}
export function drawMore({ id, title, list, recent, show = null, extra = null, whose = 'Your' }) {
  const h2 = el('h2', '', title); h2.id = `${id}-title`;
  const all = more[id] || list.length <= FEW, ul = el('ul', 'bits', ...(all ? list : list.slice(0, FEW)).map(x => small(x, show)));
  $(id).replaceChildren(h2, el('p', 'under', recent === 1 ? `${whose} last map.` : `${whose} last ${recent} maps, one bar each.`), ul,
    ...[!all && plate('plain all', `Show all ${list.length}`, () => { more[id] = true; drawMore({ id, title, list, recent, show, extra, whose }); $(id).querySelectorAll('.bit button')[FEW]?.focus(); }), extra].filter(Boolean));
}
export function talk(mix, show = null, whose = 'you') {
  const some = mix.filter(x => x.n);
  if (!some.length) return null;
  return el('div', 'talk', el('h3', '', whose === 'you' ? 'What you talk about' : 'What they talk about'), ...some.map(x => {
    const b = box(show && (() => show(x)), 'share', el('span', '', x.title), el('b', '', `${x.hit} of ${x.n}`), el('i', 'fill'));
    b.lastChild.style.setProperty('--w', x.hit / x.n); if (show) b.setAttribute('aria-label', `${x.title}: ${x.hit} of ${x.n} calls. See them`);
    return b;
  }));
}

/* ---------- Ready and Eyes ---------- */
const own = (id, title, hero, tag, ...inside) => { const h2 = el('h2', '', title); h2.id = `${id}-title`; $(id).replaceChildren(img(cut(hero), 'hero'), el('div', 'front', kicker(tag, 'gold'), h2, ...inside)); };
const top = (name, side) => el('p', 'head', el('b', '', name), el('em', '', side));
const hours = m => `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
function pulse(h) {
  const NS = 'http://www.w3.org/2000/svg', make = (tag, at) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(at)) e.setAttribute(k, v); return e; };
  const svg = make('svg', { viewBox: '0 0 400 130', preserveAspectRatio: 'none', role: 'img', 'aria-label': `Heart rate on ${h.map}, ${h.low} to ${h.high} beats a minute` });
  const x = s => (s / h.seconds * 400).toFixed(1), y = b => (120 - (b - h.low) / Math.max(1, h.high - h.low) * 106).toFixed(1);
  for (const f of h.fights) svg.append(make('rect', { x: x(f.start), y: 0, width: Math.max(2, x(f.end) - x(f.start)), height: 130, class: 'fight' }));
  svg.append(make('polyline', { points: h.points.map(([s, b]) => `${x(s)},${y(b)}`).join(' '), class: 'beat' }));
  return svg;
}
// Resting heart rate and HRV against the player's own usual range, once there are enough nights to say what is usual.
const beat = (name, r, unit) => ['inside', 'outside', 'counting'].includes(r.state) ? el('p', 'fact', el('b', '', name), ` ${Math.round(r.value)}${unit}`, r.state === 'counting' ? '' : el('small', '', `usually ${Math.round(r.low)} to ${Math.round(r.high)}`)) : null;
/** items: which halves to show. mine: false on the coach's side, where nothing links to a page about yourself. */
export function drawReady({ ready, beats, maps, today, tag, heart: given = null, items = ['sleep', 'heart'], mine = true }) {
  let s = null;
  // A strange night must not take the whole page down.
  try { if (ready.length || beats.length || given) s = summary({ ready, beats, comms: maps, today }); } catch (e) { console.warn('Ready summary', e); }
  if (!s || s.state === 'empty' && !given) return own('ready', 'Ready', 'Zenyatta', tag, el('p', 'line', mine ? 'Your sleep and heart rate, next to your maps.' : 'Nothing in the last 28 days.'), mine && link('go', 'Add my watch', '../ready/'));
  const slept = items.includes('sleep');
  const { sleep } = s, heart = given || s.heart, most = Math.max(480, ...sleep.nights.map(n => n.minutes || 0));
  own('ready', 'Ready', 'Zenyatta', tag,
    !slept ? null : sleep.known ? top('Sleep', `${sleep.known} ${sleep.known === 1 ? 'night' : 'nights'}`) : el('p', 'line', 'No sleep in the last 7 days.'),
    slept && sleep.known ? el('ol', 'nights', ...sleep.nights.map(n => {
      const d = new Date(`${n.day}T12:00:00Z`), bar = el('i', n.minutes === null ? 'gap' : n.short ? 'short' : ''), name = d.toLocaleDateString('en', { weekday: 'long', timeZone: 'UTC' });
      bar.style.setProperty('--h', (n.minutes || 0) / most);
      return el('li', '', bar, el('span', 'day', name[0]), el('span', 'sr', `${name}: ${n.minutes === null ? 'nothing' : hours(n.minutes)}`));
    })) : null,
    slept && sleep.known ? el('p', 'line', `${hours(sleep.average)} a night.`) : null,
    heart && top('Heart by fight', heart.map || '1 map'), heart && pulse(heart),
    heart?.n ? el('p', 'line', `It rose in ${heart.hit} of ${heart.n} fights.`) : null,
    items.includes('heart') && beat('Resting heart', s.resting, ''), items.includes('heart') && beat('HRV', s.hrv, ' ms'),
    mine && link('plain', 'Open Ready', '../ready/'));
}
// The middle of each part of the screen, for the small picture.
const SPOT = { middle: [50, 50, 60], killfeed: [88, 14, 30], objective: [50, 9, 26], ult: [50, 88, 26], health: [14, 88, 28], abilities: [87, 88, 28] };
const PART = { middle: 'The middle', killfeed: 'Kill feed', objective: 'Objective', ult: 'Ult', health: 'Health', abilities: 'Abilities' };
export function drawEyes({ eyes, tag, mine = true }) {
  const last = [...eyes].filter(e => e?.measures).sort((a, b) => a.at < b.at ? 1 : -1)[0], m = last?.measures;
  if (!m) return own('eyes', 'Eyes', 'Widowmaker', tag, el('p', 'line', mine ? 'Your webcam shows where you look on the screen.' : 'Nothing in the last 28 days.'), mine && link('go', 'Try your eyes', '../eyes/'));
  const checks = Number.isInteger(m.hudChecks?.n) && Number.isInteger(m.hudChecks?.hit) ? m.hudChecks : null, share = Object.entries(m.share || {}).filter(([k, v]) => SPOT[k] && v > 0);
  const screen = el('div', 'screen', img(at('../assets/art/map/ilios.webp'))), extra = share.filter(([k]) => k !== 'middle').sort((a, b) => b[1] - a[1])[0]?.[0];
  for (const [k, v] of share) { const [x, y, size] = SPOT[k], g = el('i', 'glow'); g.style.cssText = `left:${x}%;top:${y}%;width:${size}%;opacity:${Math.min(1, .45 + Number(v) * .7)}`; screen.append(g); }
  if (extra) { const [x, y] = SPOT[extra], tag = el('b', '', PART[extra]); tag.style.cssText = `${x > 60 ? 'right:3%' : x < 40 ? 'left:3%' : 'left:50%;translate:-50% 0'};${y > 50 ? `bottom:${112 - y}%` : `top:${y + 11}%`}`; screen.append(tag); }
  screen.setAttribute('role', 'img'); screen.setAttribute('aria-label', `${mine ? 'Where you looked' : 'Where they looked'}. ${share.sort((a, b) => b[1] - a[1]).map(([k, v]) => `${PART[k]} ${Math.round(v * 100)}%`).join(', ')}`);
  own('eyes', 'Eyes', 'Widowmaker', tag, share.length ? screen : null,
    checks?.n ? el('h3', '', 'Looked at the HUD') : null, checks?.n ? el('p', 'count', el('b', '', String(checks.hit)), el('i', '', `of ${checks.n}`)) : null,
    el('p', 'line', `${checks?.n ? 'Counted in 20 second stretches. ' : ''}Big areas of the screen only, a webcam cannot see more.`), last.check?.pass === false && el('p', 'quiet', 'The aim test before this one failed, so read it with care.'),
    mine && link('plain', 'Open Eyes', '../eyes/'));
}

