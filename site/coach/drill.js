// Your turn: a real fight, before it starts. Say or type a call and the four parts light up as they are heard.
import { face } from '../room/art.js';
import { readCall } from '../room/calls.js';
import { ULT_NAME, buildWords } from '../room/words.js';
import { readFight } from './fightcall.js';

const PARTS = [['what', 'What'], ['when', 'When'], ['where', 'Where'], ['if', 'What if']];
const words = buildWords();

/** The parts in one call. Speech recognition gives no commas, so each new thought is split off first. */
export function heardParts(text, { ours, theirs }) {
  const lines = text.replace(/\s+(?:and\s+)?(?=(?:when|if|once|as soon as|let'?s|wait for|otherwise|we (?:play|hold|fight|go|kite|start))\b)/gi, '\n').split('\n').filter(Boolean);
  const lineup = { ours: new Set(ours), theirs: new Set(theirs), own: null }, found = new Set();
  // "When Rein swings we go" is one thought. Read it whole as well as in pieces.
  for (const line of [text, ...lines]) for (const k of readFight(line, readCall({ text: line }, lineup, words)).parts) found.add(k);
  return PARTS.map(([k]) => k).filter(k => found.has(k));
}

const el = (tag, className = '', ...inside) => { const e = document.createElement(tag); if (className) e.className = className; e.append(...inside.filter(Boolean)); return e; };
const Speech = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;

export function drill(root, report, { onStart = () => {} } = {}) {
  const ours = [...new Set(report.players.map(p => p.hero).filter(Boolean))], theirs = report.theirs || [];
  // Lost fights with the least said come first. Those are the ones worth another go.
  const list = [...report.fights].sort((a, b) => (a.won === true) - (b.won === true) || a.count - b.count);
  let at = 0, ear = null;
  const heading = el('h2'), sides = el('div', 'sides'), four = el('ol', 'lights'), box = el('textarea'), mic = el('button', 'go talk'), verdict = el('p', 'verdict'), next = el('button', 'plain', el('span', '', 'Another fight')), form = el('div', 'say');
  heading.id = 'drill-title'; box.rows = 3; box.maxLength = 300; box.placeholder = 'Type your call'; box.setAttribute('aria-label', 'Your call'); box.autocomplete = 'off'; box.enterKeyHint = 'done';
  mic.type = next.type = 'button'; mic.append(el('span', '', 'Say it')); verdict.setAttribute('role', 'status');
  for (const [k, name] of PARTS) { const li = el('li', '', el('span', '', name)); li.dataset.part = k; four.append(li); }
  form.append(...Speech ? [mic] : [], box);

  const hero = (h, up) => { const pic = face(h), b = el('li', up ? 'up' : ''); if (pic) { const i = el('img'); i.src = pic; i.alt = h; i.loading = 'lazy'; b.append(i); } else b.append(h); if (up) b.append(el('small', '', ULT_NAME[h] && ULT_NAME[h] !== 'ult' ? ULT_NAME[h] : 'ult')); return b; };
  function read() {
    const got = heardParts(box.value, { ours, theirs }), f = list[at];
    for (const li of four.children) { const on = got.includes(li.dataset.part); li.classList.toggle('on', on); li.setAttribute('aria-label', `${li.textContent}: ${on ? 'said' : 'not yet'}`); }
    const missing = PARTS.filter(([k]) => !got.includes(k)).map(([, n]) => n.toLowerCase());
    const team = `The team said ${f.count} of 4${f.won === null ? '' : f.won ? ' and won' : ' and lost'}.`;
    verdict.textContent = !box.value.trim() ? '' : got.length === 4 ? `All four. ${team}` : `${got.length} of 4. Still missing: ${missing.join(', ')}.`;
    root.classList.toggle('full', got.length === 4);
    if (got.length === 4) hush();
  }
  function hush() { const e = ear; ear = null; mic.classList.remove('on'); mic.firstElementChild.textContent = 'Say it'; try { e?.stop(); } catch { /* Not running. */ } }
  function listen() {
    if (ear) return hush();
    onStart();
    const me = ear = new Speech(), before = '';
    Object.assign(me, { lang: 'en-US', interimResults: true, continuous: true });
    box.value = before; read();
    me.onresult = e => { if (ear !== me) return; box.value = [...e.results].map(r => r[0].transcript.trim()).join(', '); read(); };
    me.onerror = e => { if (ear !== me) return; hush(); if (e.error !== 'aborted' && e.error !== 'no-speech') verdict.textContent = e.error === 'not-allowed' ? 'The microphone is blocked for this page. You can type instead.' : 'This browser could not hear you. You can type instead.'; };
    me.onend = () => { if (ear === me) hush(); };
    mic.classList.add('on'); mic.firstElementChild.textContent = 'Listening';
    try { me.start(); } catch { hush(); }
  }
  function show() {
    const f = list[at];
    hush(); box.value = '';
    heading.replaceChildren('Your turn ', el('span', '', `Call fight ${f.number}`));
    const row = (name, heroes, up = []) => el('div', name === 'You' ? 'us' : 'them', el('b', '', name), el('ul', '', ...heroes.slice(0, 5).map(h => hero(h, up.includes(h)))));
    sides.replaceChildren(row('You', ours, f.ready?.ours), row('Them', theirs, f.ready?.theirs));
    read();
  }
  box.addEventListener('input', read); box.addEventListener('focus', onStart);
  mic.addEventListener('click', listen);
  next.addEventListener('click', () => { at = (at + 1) % list.length; show(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) hush(); });
  root.replaceChildren(heading, sides, four, form, verdict, el('div', 'after', next, Speech && el('small', '', 'Your browser may send your voice to its maker to turn it into text.')));
  root.hidden = !list.length || !theirs.length || !ours.length;
  if (!root.hidden) show();
  return hush;
}
