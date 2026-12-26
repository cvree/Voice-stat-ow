// A small, made-up run of the bot: the visitor sends the same two messages and presses the same button as in Discord.
const chat = document.querySelector('[data-chat]'), body = chat.querySelector('[data-body]'), send = chat.querySelector('[data-send]'), status = document.querySelector('[data-status]');
const opening = [...body.children];
const calls = [
  ['Rook', 'Start on Ana.'],
  ['Quill', 'Okay, on my call.'],
  ['Mira', 'Got it, kitsune ready.'],
  ['You', 'I have pulse.'],
  ['Quill', 'Go now, go now.']
];
let agreed = false, run = 0;

const el = (tag, className, text) => { const e = document.createElement(tag); if (className) e.className = className; if (text) e.textContent = text; return e; };
const button = (className, label, act) => { const b = el('button', className), s = el('span', '', label); b.type = 'button'; b.dataset.act = act; b.append(s); return b; };
const player = name => chat.querySelector(`[data-who="${name}"]`);
const say = text => { status.textContent = text; };
// Resolves only while the same run is on screen, so pressing Again never mixes two runs.
const wait = ms => { const mine = run; return new Promise(done => setTimeout(() => { if (mine === run) done(); }, ms)); };
const command = (text, act) => { const b = button('go', 'Send', act); send.replaceChildren(el('code', '', text), b); return b; };
const heard = ([who, text]) => { const p = el('p', 'heard'); p.append(el('b', '', who), el('span', '', text)); return p; };
const mine = () => calls.filter(([who]) => who !== 'You' || agreed);

function reset() {
  run++; agreed = false;
  chat.querySelectorAll('[data-who]').forEach(p => p.classList.remove('in', 'out', 'talk'));
  body.replaceChildren(...opening);
  return command('/scrim start', 'start');
}

function ask() {
  const card = el('div', 'from'), face = el('img'), text = el('div'), choose = el('div', 'choose');
  face.src = '../assets/art/face/bastion.webp'; face.alt = '';
  choose.append(button('', 'Agree', 'agree'), button('', "Don't record me", 'decline'));
  text.append(el('b', '', 'Voice Stat bot'), el('p', '', 'Want your voice in the scrim review?'), choose);
  card.append(face, text);
  body.replaceChildren(card);
  send.replaceChildren(el('span', 'wait', 'Your turn. Pick one.'));
  choose.firstElementChild.focus({ preventScroll: true });
}

async function record(yes) {
  agreed = yes;
  player('You').classList.add(yes ? 'in' : 'out');
  body.replaceChildren(el('p', 'rec', 'Recording'));
  command('/scrim stop', 'stop').focus({ preventScroll: true });
  say(yes ? 'You and your team are being recorded. Send /scrim stop when the scrim is over.' : 'Your team is being recorded and you are not. Send /scrim stop when the scrim is over.');
  for (const name of ['Rook', 'Quill', 'Mira', 'Bell']) { await wait(220); player(name).classList.add('in'); }
  for (const call of mine()) {
    await wait(650);
    chat.querySelector('.talk')?.classList.remove('talk');
    player(call[0]).classList.add('talk');
    body.append(heard(call));
  }
  await wait(900);
  chat.querySelector('.talk')?.classList.remove('talk');
}

async function finish() {
  run++;
  chat.querySelector('.talk')?.classList.remove('talk');
  for (const name of ['Rook', 'Quill', 'Mira', 'Bell']) player(name).classList.add('in');
  body.replaceChildren(el('p', 'rec done', 'Writing it down'));
  send.replaceChildren(el('span', 'wait', 'You are done. The bot is not.'));
  for (const call of mine()) { await wait(260); body.append(heard(call)); }
  await wait(450);
  body.firstElementChild.textContent = 'All written down';
  const open = el('a', 'go'); open.href = '../room/'; open.append(el('span', '', 'Watch the fight'));
  send.replaceChildren(open, button('plain', 'Again', 'again'));
  open.focus({ preventScroll: true });
  say('The transcript is ready. Fight Room opens by itself on the PC running the bot.');
}

chat.addEventListener('click', e => {
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'start') ask();
  if (act === 'agree' || act === 'decline') record(act === 'agree');
  if (act === 'stop') finish();
  if (act === 'again') reset().focus({ preventScroll: true });
});
send.querySelector('[data-act]').hidden = false;

// The bot runs on a PC, so a phone gets a way to pass the page on.
const share = document.querySelector('[data-share]');
if (navigator.share && matchMedia('(pointer: coarse)').matches) {
  share.hidden = false;
  share.addEventListener('click', () => navigator.share({ title: 'Voice Stat bot', url: new URL('#setup', location.href).href }).catch(() => {}));
}
