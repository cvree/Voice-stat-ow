// The coach's side. It keeps one key in this browser. What a player shares is opened in memory and never written down.
import { $, bigTitle, drawEyes, drawMore, drawReady, el, fold, kicker, plate, talk } from '../cards.js';
import { DAYS, digits, MAX_BYTES, newKey, open } from '../share.js';
import * as store from '../store.js';
import { build } from '../view.js';

const ID = 'coach-key';
let key = null;
const tell = text => { $('said').textContent = text; };
function ask(text, answers) {
  const close = act => () => { $('ask').hidden = true; $('ask').replaceChildren(); act?.(); };
  $('ask').replaceChildren(el('p', '', text), el('div', 'tools', ...answers.map(([label, act]) => plate('plain', label, close(act))))); $('ask').hidden = false; $('ask').querySelector('button').focus();
}

/* ---------- The code ---------- */
async function make() {
  try {
    const fresh = await newKey(); await store.put('settings', { id: ID, ...fresh }); key = fresh;
    // Ask the browser not to clear it when space is short. Without the key no file opens.
    navigator.storage?.persist?.().catch(() => {});
    await draw(); tell('');
  } catch { tell('This browser cannot keep a code. Try another one, not a private window.'); }
}
const link = () => `${new URL('../', location.href).href.split(/[?#]/)[0]}#coach=${key.code}`;
async function draw() {
  if (!key) return $('key').replaceChildren(el('div', 'tools', plate('go', 'Get my code', make)));
  $('key').replaceChildren(el('p', 'digits', await digits(key.code)), el('p', 'quiet', 'Read these numbers to your player, so they know the code is yours.'),
    el('div', 'tools', plate('go', 'Copy my code', async () => {
      try { await navigator.clipboard.writeText(link()); tell('Copied. Send the link to your player.'); } catch { const i = el('input'); i.value = link(); i.readOnly = true; $('said').replaceChildren(el('label', 'field', el('span', '', 'Send this link to your player'), i)); i.focus(); i.select(); }
    }), plate('plain', 'Open an update', () => $('file').click()),
    plate('plain', 'New code', () => ask('Updates made for your old code stop opening, and every player needs the new one.', [['Keep this one'], ['Make a new code', make], ['Delete my code', async () => { try { await store.remove('settings', ID); key = null; await draw(); tell('Deleted. Updates made for it stay closed.'); } catch { tell('The code could not be deleted. Try again.'); } }]]))),
    el('p', 'quiet', 'Your code lives in this browser. Come back to this one to open updates.'));
}

/* ---------- One update ---------- */
async function take(file) {
  if (!file) return;
  tell(''); shut(false);
  if (!key) return tell('Get your code first. Your player needs it to make an update.');
  if (file.size > MAX_BYTES) return tell('That is not an update from a player.');
  try { show(await open(await file.text(), key)); } catch (e) { tell(e?.plain ? e.message : 'That file could not be opened.'); }
}
function show(x) {
  const has = k => x.items.includes(k), tag = `Shared by ${x.name}`, V = has('comms') ? build(x.maps) : null, job = V?.current;
  $('shared-title').textContent = tag;
  $('shared-made').textContent = `Made ${new Date(x.made).toLocaleDateString('en', { day: 'numeric', month: 'long', year: 'numeric' })}. Not saved here.`;
  $('ready').hidden = !has('sleep') && !has('heart'); $('eyes').hidden = !has('eyes'); $('comms').hidden = $('play').hidden = !V; $('working').hidden = !has('comms');
  fold();
  if (!$('ready').hidden) drawReady({ ready: x.ready, beats: [], maps: [], today: x.today, heart: x.heart, items: x.items, tag, mine: false });
  if (has('eyes')) drawEyes({ eyes: x.eyes, tag, mine: false });
  if (has('comms')) {
    const h2 = el('h2', '', ...(job ? bigTitle(job.title) : [V ? 'No objective right now' : 'No maps yet'])); h2.id = 'working-title';
    // Counts of these days only. The verdict needs older maps, and those stay with the player.
    const c = job && V.maps.reduce((t, m) => ({ hit: t.hit + (m.counts[job.id]?.hit || 0), n: t.n + (m.counts[job.id]?.n || 0) }), { hit: 0, n: 0 });
    $('working').replaceChildren(kicker('Working on'), h2, ...job ? [c.n ? el('p', 'count', el('b', '', String(c.hit)), el('i', '', `of ${c.n}`)) : el('p', 'none-yet', 'No chances yet'), el('p', 'line', job.does, el('small', '', `Every map in the ${DAYS} days before this update.`))] : [], ...job?.say ? [el('blockquote', 'say', `“${job.say}”`)] : []);
  }
  if (V) {
    drawMore({ id: 'comms', title: 'Comms', list: V.comms, recent: V.recent, whose: 'Their', extra: talk(V.mix, null, 'they') });
    drawMore({ id: 'play', title: 'Play', list: V.play, recent: V.recent, whose: 'Their' });
  }
  $('view').hidden = false; $('view').scrollIntoView(); $('shared-title').focus({ preventScroll: true });
}
function shut(back = true) {
  for (const id of ['ready', 'eyes', 'comms', 'play', 'working', 'shared-title', 'shared-made']) $(id).replaceChildren();
  $('view').hidden = true; if (back) { scrollTo({ top: 0 }); $('key').querySelector('button')?.focus(); }
}
$('shut').addEventListener('click', () => shut());
$('file').addEventListener('change', e => { take(e.target.files[0]); e.target.value = ''; });
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); take(e.dataTransfer.files[0]); });
// A page the browser kept for the back button would bring the data back.
addEventListener('pagehide', () => shut(false));

try { key = await store.get('settings', ID) || null; } catch { tell('This browser cannot keep a code. Try another one, not a private window.'); }
await draw();
document.body.classList.add('loaded');
