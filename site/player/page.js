// The player's own page. It reads what is kept on this device and draws it. Nothing here talks to another computer.
import { $, bigTitle, cut, drawEyes, drawMore, drawReady, el, fold, img, kicker, plate, talk } from './cards.js';
import { MAX_BYTES, merge, readFile, readKept, TOO_BIG, writeFile } from './data.js';
import { adult, access, allow, digits, isAdult, ITEMS, localDay, makeUpdate, none, readCode, takeBack, whoSees } from './share.js';
import * as store from './store.js';
import { build, chances, missing, verdictOf } from './view.js';

const day = iso => new Date(iso).toLocaleDateString('en', { day: 'numeric', month: 'short' });
const clock = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const maps = n => `${n} ${n === 1 ? 'map' : 'maps'}`;
const show = x => evidence({ title: x.title, rule: x.does, list: chances(x.maps, x.id), id: x.id, better: x.better });

const EMPTY = { player: '', maps: [], ready: [], beats: [], eyes: [] };
let coach = null, mine = { ...EMPTY }, example = null, V = null, shown = null, saves = true;
const now = () => example || mine;

/* ---------- The lines behind a number ---------- */
let opener = null;
function evidence({ title, rule, list, id, better = 'more' }) {
  const goal = better === 'more', names = goal ? ['Hit', 'Missed'] : ['It happened', 'It did not'], hits = list.filter(c => c.hit).length;
  $('sheet-title').textContent = title;
  $('sheet-rule').textContent = rule;
  const draw = want => {
    for (const b of $('sheet-switch').children) b.setAttribute('aria-pressed', String(b.dataset.want === want));
    const some = list.filter(c => want === 'all' || (want === 'hit') === c.hit), groups = Map.groupBy(some, c => c.id);
    $('sheet-list').replaceChildren(...[...groups.values()].reverse().map(group => {
      const told = group.filter(c => c.text || c.note || c.fight !== null), rest = group.length - told.length;
      return el('section', '', el('h3', '', group[0].map || 'Map', el('small', '', day(group[0].day))),
        told.length ? el('ul', 'lines', ...told.map(c => row(c, id, names))) : null,
        rest ? el('p', 'rest', `${rest} ${told.length ? 'more' : ''} ${rest === 1 ? 'chance' : 'chances'} with no line kept.`.replace('  ', ' ')) : null);
    }));
    $('sheet').scrollTop = 0;
  };
  $('sheet-switch').replaceChildren(...[['all', 'All', list.length], ['miss', names[1], list.length - hits], ['hit', names[0], hits]].map(([want, label, n]) => { const b = plate('', `${label} ${n}`, () => draw(want)); b.dataset.want = want; b.disabled = !n; return b; }));
  draw('all');
  opener = document.activeElement;
  $('sheet').showModal(); $('sheet-title').focus();
}
// me is the name this player had on that map. Files from before the bot wrote it down only have the name on the file.
function said(words, me, className) {
  const own = Boolean(words.by) && words.by === (me || now().player);
  return el('p', `bubble ${className || ''}`, el('small', '', own ? 'You' : words.by || 'Someone'), el('q', '', words.text));
}
function row(c, id, [yes, no]) {
  return el('li', c.hit ? 'hit' : 'miss',
    el('b', 'slab', el('span', '', c.fight === null ? 'Any' : `Fight ${c.fight}`, c.t !== null && el('small', '', clock(c.t)))),
    el('div', 'words', el('em', '', c.hit ? yes : no), c.to?.text && said(c.to, c.me), c.text ? said(c, c.me, c.to?.text && 'reply') : !c.note && el('p', 'rest', 'No line here.'), c.note && el('p', 'note', c.note)));
}
$('shut').addEventListener('click', () => $('sheet').close());
$('sheet').addEventListener('click', e => { if (e.target === $('sheet')) $('sheet').close(); });
$('sheet').addEventListener('close', () => opener?.isConnected && opener.focus());

/* ---------- The one thing to work on ---------- */
function counted(c, label, act) {
  const b = el('button', 'count', el('b', '', String(c.hit)), el('i', '', `of ${c.n}`), el('span', 'see', el('span', '', 'See them')));
  b.type = 'button'; b.setAttribute('aria-label', `${label}: ${c.hit} of ${c.n}. See them`); b.addEventListener('click', act);
  return b;
}
function drawStage() {
  const o = V?.current, h1 = el('h1'); h1.id = 'stage-title';
  $('stage-hero').src = cut(V?.hero) || cut('Kiriko');
  $('stage').classList.toggle('open', !V);
  if (!V) {
    h1.append('Get better at ', el('span', '', 'one thing'));
    const file = plate('go', 'Open my file', () => $('file').click());
    return $('stage-front').replaceChildren(h1, el('p', 'line', 'Your bot counts it on every map. This page shows if it is working.'), el('div', 'starts', file, plate('plain', 'Try a made-up player', openExample)), el('p', 'quiet', 'No file yet? Type /scrim me in Discord.'));
  }
  if (!o) {
    h1.append('No objective ', el('span', '', 'right now'));
    return $('stage-front').replaceChildren(kicker(now().player || 'You'), h1, el('p', 'line', 'The coach picks one after your next map.'));
  }
  h1.append(...bigTitle(o.title)); h1.classList.toggle('long', o.title.length > 20);
  const { p } = o, start = p.phase === 'start', c = start ? p.before : p.now, list = start ? o.maps.before : o.maps.now;
  const left = missing(p);
  const next = start ? `${left} until your starting number is set` : p.state === 'counting' ? `${left} until there is an answer` : verdictOf(o).title;
  $('stage-front').replaceChildren(kicker('Your objective'), h1,
    c.n ? counted(c, o.title, () => evidence({ title: o.title, rule: o.does, list: chances(list, o.id), id: o.id, better: o.better })) : el('p', 'none-yet', 'No chances yet'),
    el('p', 'line', o.does, el('small', '', `One chance: ${o.chance[0].toLowerCase()}${o.chance.slice(1)}.`)),
    ...o.say ? [el('blockquote', 'say', `“${o.say}”`)] : [], el('p', 'quiet', next));
}

/* ---------- Is it working ---------- */
function ticks(o, name, list, c, tone) {
  const all = chances(list, o.id), b = el('button', `tally ${tone}`);
  b.type = 'button'; b.setAttribute('aria-label', `${name}: ${c.hit} of ${c.n}. See them`);
  // Empty places show how far it is to forty, so a short row never looks like a finished one.
  const places = Math.max(V.need, all.length), rows = Math.max(2, Math.round(places / 24)), row = el('span', 'row', ...all.map(x => el('i', x.hit ? 'on' : '')), ...Array.from({ length: Math.max(0, V.need - all.length) }, () => el('i', 'free')));
  row.style.setProperty('--cols', Math.ceil(places / rows));
  b.append(el('span', 'head', el('b', '', name), el('em', '', `${c.hit} of ${c.n}`)), row);
  if (c.n) b.addEventListener('click', () => evidence({ title: name, rule: `${o.title} ${o.does}`, list: all, id: o.id, better: o.better })); else b.disabled = true;
  return b;
}
function drawProof() {
  const o = V.objectives.find(o => o.id === shown) || V.shown;
  $('proof').hidden = !o;
  if (!o) return;
  shown = o.id;
  const v = verdictOf(o), tone = o.p.phase === 'start' ? 'counting' : o.p.state, h2 = el('h2', '', v.title), s = o.p.stick;
  h2.id = 'proof-title';
  const face = [o.hero, 'Lúcio', 'Juno'].find(h => h && cut(h) && h !== V.hero) || 'Lúcio';
  $('proof').dataset.tone = tone;
  const art = img(cut(face), 'hero'); art.loading = 'eager';
  $('proof').replaceChildren(art, el('div', 'front', kicker(v.plate, tone), h2, el('p', 'which', o.title),
    ticks(o, 'Before', o.maps.before, o.p.before, 'was'), ticks(o, 'Now', o.maps.now, o.p.now, tone), s?.n ? ticks(o, 'Later', o.maps.stick, s, s.state === 'lost' ? 'was' : tone) : null,
    el('p', 'line', v.text), v.next && el('p', 'quiet', v.next)));
}

/* ---------- The season ---------- */
const MARK = { start: 'New', counting: 'Counting', same: 'No change', worse: 'Went down', improved: 'Improved', stuck: 'It stuck', slipped: 'Slipped' };
function drawSeason() {
  $('tops').hidden = !V.objectives.length;
  const h2 = el('h2', '', 'Your season'); h2.id = 'tops-title';
  $('tops').replaceChildren(h2, el('p', 'under', `${maps(V.maps.length)}. Pick one to see its proof.`), el('ul', 'road', ...[...V.objectives].reverse().map(o => {
    const { p } = o, b = el('button', `leg ${o.mark}`, el('span', 'slab', el('span', '', MARK[o.mark])),
      el('span', 'what', el('b', '', o.job || o.title), el('span', 'path', ...V.maps.map(m => el('i', m.job?.id === o.id ? 'on' : ''))), el('small', '', p.now.n ? `${p.before.hit} of ${p.before.n}, then ${p.now.hit} of ${p.now.n}` : `${p.before.hit} of ${p.before.n} so far`)));
    b.type = 'button'; b.setAttribute('aria-pressed', String(shown === o.id));
    b.addEventListener('click', () => { shown = o.id; drawProof(); drawSeason(); $('proof').focus({ preventScroll: true }); $('proof').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); });
    return el('li', '', b);
  })));
}

/* ---------- Files ---------- */
const tell = text => { $('said').textContent = text; };
/** A question with its answers. The page waits for one of them. */
function ask(text, answers, box = $('ask')) {
  const close = act => () => { box.hidden = true; box.replaceChildren(); act?.(); };
  box.replaceChildren(el('p', '', text), el('div', 'tools', ...answers.map(([label, act, kind = 'plain']) => plate(kind, label, close(act)))));
  box.hidden = false; box.querySelector('button').focus();
}
async function keep(kind, list) { if (saves) try { await Promise.all(list.map(r => store.put(kind, r))); } catch { saves = false; } }
async function take(file) {
  if (!file) return;
  tell(''); $('ask').hidden = true;
  $('data').scrollIntoView({ block: 'nearest' });
  if (file.size > MAX_BYTES) return tell(TOO_BIG);
  let read;
  try { read = readFile(await file.text()); } catch { read = { error: 'That file could not be read. Try again.' }; }
  if (read.error) return tell(read.error);
  const other = mine.player && read.player && read.player !== mine.player && (mine.maps.length || mine.ready.length || mine.beats.length || mine.eyes.length || coach);
  if (!other) return add(read);
  const more = [mine.maps.length && 'maps', mine.ready.length && 'sleep', (mine.ready.length || mine.beats.length) && 'heart', mine.eyes.length && 'eye data'].filter(Boolean).join(', ') || 'data';
  ask(`This file is from ${read.player}. What is here is from ${mine.player}. Showing ${read.player} deletes ${mine.player}'s ${more} from this device${coach ? ` and stops sharing with ${coach.name}` : ''}. Save a copy first if you want it.`, [['Leave it', () => tell('Nothing changed.')], ['Same person, add them', () => add(read)], [`Show ${read.player} instead`, async () => {
    const { left, google } = saves ? await forget() : { left: false };
    // Half of one person and half of another must never sit here together.
    if (left) return tell(`Not everything from ${mine.player} could be deleted, so ${read.player} was not added.`);
    if (!saves) mine = { ...EMPTY };
    await add(read); if (google) tell(`${$('said').textContent} ${GOOGLE}`);
  }, 'plain danger']]);
}
async function add(read) {
  example = null; shown = null;
  const m = merge(mine.maps, read.maps), byId = (old, fresh) => [...new Map([...old, ...fresh].map(x => [x.id, x])).values()];
  mine = { ...mine, player: read.player || mine.player, maps: m.maps, ready: byId(mine.ready, read.own.ready), beats: byId(mine.beats, read.own.beats), eyes: byId(mine.eyes, read.own.eyes) };
  // As merged, not as read: lines that were kept from before stay kept.
  const fresh = new Set(read.maps.map(x => x.id)); await keep('comms', m.maps.filter(x => fresh.has(x.id)));
  for (const kind of ['ready', 'beats', 'eyes']) await keep(kind, read.own[kind]);
  await keep('settings', [{ id: 'player', name: mine.player }]);
  draw();
  tell([m.added ? `${maps(m.added)} added.` : 'No new maps.', m.again && `${m.again} already here.`, read.skipped > 0 && `${read.skipped} could not be read.`, !saves && 'This browser will not keep them. They are gone when you close the page.'].filter(Boolean).join(' '));
  scrollTo({ top: 0 });
}
$('file').addEventListener('change', e => { take(e.target.files[0]); e.target.value = ''; });
addEventListener('dragover', e => { e.preventDefault(); $('drop').classList.add('over'); });
addEventListener('dragleave', e => { if (!e.relatedTarget) $('drop').classList.remove('over'); });
addEventListener('drop', e => { e.preventDefault(); $('drop').classList.remove('over'); take(e.dataTransfer.files[0]); });

$('save').addEventListener('click', () => {
  const a = el('a'), { player, maps, ready, beats, eyes } = mine;
  let file;
  try { file = new Blob([writeFile({ player, maps, own: { ready, beats, eyes } })], { type: 'application/json' }); } catch { return tell('There is too much here for one file. Nothing was saved.'); }
  a.href = URL.createObjectURL(file); a.download = 'voice-stat-my-data.json'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  const big = file.size > MAX_BYTES ? ' It is over 200 MB, so this page cannot open it again. Keep what is here too.' : file.size > 30e6 ? ` It is ${Math.round(file.size / 1e6)} MB, so opening it again takes a while.` : '';
  tell(`${ready.length || beats.length || eyes.length ? 'Saved. This file also holds your sleep, heart and eye data, so keep it to yourself. Films and your coach are not in it.' : 'Saved.'}${big}`);
});
const KEY = 'coach-key';
$('wipe').addEventListener('click', async () => {
  const key = await store.get('settings', KEY).catch(() => null);
  ask(`Delete every map, night, heart rate and eye recording on this device, and stop sharing? This cannot be undone.${key ? ' Your own coach code opens updates from your players. It stays, unless you pick that too.' : ''}`,
    [['Keep it', () => $('wipe').focus()], ['Yes, delete it all', () => wipe(), 'plain danger'], ...key ? [['Delete that and my coach code', () => wipe(true), 'plain danger']] : []]);
});
/** Everything about this player goes. A coach code in the same browser belongs to their work with others, so it only goes when asked for. */
async function forget(key = false) {
  let left = false, google = false;
  // Google keeps its permission until it is told, and that has to happen while the sign-in still exists.
  try {
    const { SOURCE, revoke, signedIn } = await import('../ready/fitbit.js'), used = mine.ready.some(r => (r.from ? Object.values(r.from) : [r.source]).includes(SOURCE));
    if ((used || signedIn()) && !await revoke()) google = true;
  } catch { google = true; }
  try {
    for (const kind of store.KINDS) if (kind !== 'settings') await store.clear(kind);
    for (const { id } of await store.all('settings')) if (key || id !== KEY) await store.remove('settings', id);
  } catch { left = true; }
  // Eye recordings wait in a folder of their own.
  try { const { vault } = await import('../eyes/vault.js'); for (const { id } of await vault.list()) await vault.drop(id); } catch { left = true; }
  if (!left) { mine = { ...EMPTY }; coach = null; form = null; shown = null; $('share-ask').hidden = true; hint(''); }
  return { left, google };
}
const GOOGLE = 'Google may still list the permission. You can take it back in your Google account.';
async function wipe(key = false) {
  const { left, google } = await forget(key);
  if (left) return tell('Not everything could be deleted. Clear this site\'s data in your browser settings.');
  draw(); tell(google ? `Deleted from this device. ${GOOGLE}` : 'Deleted. Nothing is left here.'); $('data').scrollIntoView();
}

/* ---------- One coach ---------- */
// form: a code that is being checked. Nothing is shared until its digits are confirmed.
let form = null;
const hint = text => { $('share-said').textContent = text; }, askHere = (text, answers) => ask(text, answers, $('share-ask'));
const oops = e => hint(e?.plain ? e.message : 'That did not work. Nothing was shared.');
const field = (label, value, type) => { const i = el('input'); i.value = value; i.maxLength = 40; i.autocomplete = 'off'; i.addEventListener('input', () => type(i.value)); return el('label', 'field', el('span', '', label), i); };
/** One switch for each kind. on(kind, value) says if it may change. */
function switches(items, change) {
  return el('div', 'toggles', ...Object.entries(ITEMS).map(([k, name]) => {
    const b = el('button', 'toggle', el('span', '', name), el('i')), set = v => { items[k] = v; b.setAttribute('aria-checked', String(v)); };
    b.type = 'button'; b.setAttribute('role', 'switch'); set(items[k]);
    b.addEventListener('click', async () => {
      const v = !items[k];
      const go = async () => { set(v); try { await change?.(); } catch (e) { set(!v); oops(e); } };
      if (v && k !== 'comms' && !await adult()) return askHere('Are you 18 or over?', [['Yes', async () => { try { await isAdult(); } catch (e) { return oops(e); } b.focus(); go(); }], ['No', () => hint('Sleep, heart and eye data can be shared by players who are 18 or over. Call counts are for everyone.')]]);
      hint(''); go();
    });
    return b;
  }));
}
async function check(said) {
  hint('');
  try {
    const code = await readCode(said);
    if (code === coach?.code) return hint(`${coach.name} already has access.`);
    form = { code, digits: await digits(code), name: '', player: mine.player, items: none() }; drawShare(); $('share').querySelector('.field input')?.focus({ preventScroll: true });
  } catch (e) { oops(e); }
}
async function confirmCoach() {
  if (!form.name.trim()) return hint('Type your coach\'s name.');
  if (!Object.values(form.items).some(Boolean)) return hint('Switch on at least one thing.');
  const go = async () => { try { coach = await allow(form); form = null; draw(); hint(`${coach.name} is your coach here. Make an update when you want them to see something.`); $('share-title').scrollIntoView({ block: 'start' }); } catch (e) { oops(e); } };
  if (!coach) return go();
  askHere(`${coach.name} gets no more updates. Share with ${form.name.trim()} instead?`, [['Yes, change coach', go], ['Keep it as it is', () => { form = null; drawShare(); }]]);
}
async function sendUpdate() {
  try {
    // The answer goes away when the Ready page is emptied.
    if ((coach.items.sleep || coach.items.heart || coach.items.eyes) && !await adult()) return askHere('Are you 18 or over?', [['Yes', async () => { try { await isAdult(); } catch (e) { return oops(e); } sendUpdate(); }], ['No', () => hint('Sleep, heart and eye data can be shared by players who are 18 or over.')]]);
    const u = await makeUpdate(), a = el('a');
    a.href = URL.createObjectURL(new Blob([u.text], { type: 'application/json' })); a.download = u.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    hint(`Saved, with ${u.inside.map(k => ITEMS[k].toLowerCase()).join(', ')} from the last 28 days. Send the file to ${u.coach}. Only their browser can open it.`);
  } catch (e) { oops(e); if (!await access().catch(() => coach)) { coach = null; draw(); } }
}
function codeBox(button) {
  const i = el('input'), f = el('form', 'code', el('label', 'field', el('span', '', 'Your coach\'s code or link'), i)), b = plate('go', button, () => {});
  i.autocomplete = 'off'; i.spellcheck = false; b.type = 'submit'; f.append(b);
  f.addEventListener('submit', e => { e.preventDefault(); check(i.value); });
  return f;
}
function drawShare() {
  $('share').hidden = Boolean(example) || !saves;
  const h2 = $('share-title'), body = $('share-body');
  if (form) {
    h2.textContent = 'Is this your coach?';
    return body.replaceChildren(el('p', 'line', 'Ask them to read out their numbers. They must be the same.'), el('p', 'digits', form.digits),
      field('Your coach\'s name', form.name, v => { form.name = v; }), field('Your name', form.player, v => { form.player = v; }), el('h3', '', 'What they may see'), switches(form.items),
      el('div', 'tools', plate('go', 'Same numbers, share', confirmCoach), plate('plain', 'Not now', () => { form = null; hint(''); drawShare(); })));
  }
  if (!coach) {
    h2.textContent = 'Share with one coach';
    const to = el('a', '', 'Are you the coach? Get your code here.'); to.href = 'coach/';
    return body.replaceChildren(el('p', 'line', 'You pick what they see. You can take it back.'), codeBox('Next'), el('p', 'quiet', to));
  }
  h2.textContent = `Shared with ${coach.name}`;
  digits(coach.code).then(d => { const p = body.querySelector('.theirs'); if (p) p.textContent = `Their numbers: ${d}`; });
  const more = el('details', 'swap', el('summary', '', 'Change coach'), codeBox('Next'));
  body.replaceChildren(el('p', 'line', 'They see nothing until you send an update. No quotes, no video.'), switches(coach.items, async () => {
    // Taken back in another tab: a switch must not bring it back.
    if ((await access())?.code !== coach.code) { coach = await access(); draw(); throw Object.assign(new Error('This was changed in another window.'), { plain: true }); }
    coach = await allow(coach); draw();
  }), el('div', 'tools', plate('go', 'Make an update', sendUpdate), plate('plain danger', 'Take it back', () => askHere(`Stop sharing with ${coach.name}? They get no new updates. It cannot erase what they already opened, and a file you already sent may still open for 28 days.`, [
    ['Yes, take it back', async () => { try { const { name } = coach; await takeBack(); coach = null; draw(); hint(`${name} gets nothing new.`); } catch (e) { oops(e); } }], ['Keep sharing']]))), more, el('p', 'quiet theirs'));
}
function fromLink() { if (!location.hash.startsWith('#coach=')) return; const said = location.hash; history.replaceState(null, '', location.pathname); check(said).then(() => $('share').scrollIntoView()); }
addEventListener('hashchange', fromLink);

/* ---------- A made-up player: only ever in memory ---------- */
async function openExample() {
  try {
    const [{ sampleFile, sampleEyes, DAY }, { demo }] = await Promise.all([import('./sample.js'), import('../ready/demo.js')]), read = readFile(JSON.stringify(sampleFile())), d = demo(DAY);
    example = { ...EMPTY, player: read.player, maps: read.maps, ready: d.ready, beats: d.beats, played: d.comms, eyes: [sampleEyes()], today: DAY };
  } catch { return tell('The made-up player could not be loaded. Reload the page.'); }
  shown = null; fold(); tell(''); draw(); scrollTo({ top: 0 }); $('leave').focus({ preventScroll: true });
}
$('try').addEventListener('click', openExample);
$('leave').addEventListener('click', () => { example = null; shown = null; draw(); scrollTo({ top: 0 }); });

/* ---------- Draw ---------- */
function draw() {
  V = build(now().maps); shown ||= V?.shown?.id || null;
  document.body.classList.toggle('is-example', Boolean(example));
  $('example').hidden = !example; $('season').hidden = !V;
  drawStage();
  if (V) { drawProof(); drawSeason(); drawMore({ id: 'comms', title: 'Comms', list: V.comms, recent: V.recent, show, extra: talk(V.mix, show) }); drawMore({ id: 'play', title: 'Play', list: V.play, recent: V.recent, show }); }
  const { ready, beats, eyes, maps: played } = now(), who = example ? null : coach;
  drawReady({ ready, beats, maps: example?.played || played, today: example?.today || localDay(), tag: whoSees(who, 'ready') }); drawEyes({ eyes, tag: whoSees(who, 'eyes') }); drawShare();
  const have = mine.maps.length, any = have || mine.ready.length || mine.beats.length || mine.eyes.length;
  $('kept').replaceChildren(...have ? [`${maps(have)}${mine.player ? ` from ${mine.player}` : ''}. New ones? Type `, el('b', '', '/scrim me'), ' in Discord and open the file here.'] : ['Type ', el('b', '', '/scrim me'), ' in Discord. The bot sends you a file. Open it here.']);
  $('save').hidden = $('wipe').hidden = !any || Boolean(example); $('try').hidden = Boolean(example);
}
async function start() {
  try {
    const [comms, ready, beats, eyes, who, given] = await Promise.all([store.all('comms'), store.all('ready'), store.all('beats'), store.all('eyes'), store.get('settings', 'player'), access()]);
    mine = { ...mine, player: who?.name || '', maps: readKept(comms), ready, beats, eyes }; coach = given;
  } catch { saves = false; tell('This browser does not let the page keep anything. You can look, but it is gone when you close it.'); }
  if (location.hash === '#example') await openExample(); else draw();
  document.body.classList.add('loaded'); fromLink();
}
start();
