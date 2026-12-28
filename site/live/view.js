// The parts of the Live page that need no page: ults in a line, and what to say at each stage.
import { buildWords, plain } from '../room/words.js';

const { ults, ultRe } = buildWords();
// Everyday words that are also ult names. Without a game log there is no telling them apart, so they are left alone.
const EVERYDAY = new Set(['copy', 'walls', 'sun', 'tree', 'ray', 'rush', 'surge', 'override', 'window', 'cage', 'coal', 'fox', 'tire', 'mines', 'spree', 'sanctuary', 'artillery']);

// Splits a line into plain text and ult names: [{ text }, { text, hero }].
export function ultsIn(text) {
  const low = plain(text), out = [];
  if (low.length !== text.length) return [{ text }]; // An accent moved the letters, so the places would not match.
  let from = 0;
  for (const m of low.matchAll(ultRe)) {
    if (EVERYDAY.has(m[1])) continue;
    if (m.index > from) out.push({ text: text.slice(from, m.index) });
    from = m.index + m[1].length;
    out.push({ text: text.slice(m.index, from), hero: ults.get(m[1]) });
  }
  if (from < text.length || !out.length) out.push({ text: text.slice(from) });
  return out;
}

export const clock = s => { s = Math.max(0, Math.floor(s)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}`; };
const some = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const left = s => s === null ? 'Working out how long this takes' : s < 50 ? 'Under a minute left' : `About ${some(Math.max(1, Math.round(s / 60)), 'minute')} left`;
const mb = n => Math.round(n / 1e6);

// title, number and detail for the top of the page, the step it is on (0 to 3) and how full that step is.
export function headline(s, lines) {
  const talking = s.people.reduce((n, p) => n + p.blocks.reduce((t, [a, b]) => t + b - a, 0), 0);
  if (s.stage === 'recording') return { title: 'Recording', number: clock(s.length), detail: s.people.length ? `${some(s.people.length, 'player')} agreed\n${clock(talking)} of talking so far` : 'Press Agree in Discord to be recorded', step: 0, part: 0 };
  if (s.stage === 'waiting') return { title: 'Next in line', detail: 'The recording is saved.\nWriting starts in a moment.', step: 1, part: 0 };
  if (s.stage === 'model' && s.model.state === 'download') {
    const { done, total } = s.model, part = total ? done / total : 0;
    return { title: 'Getting the speech model', number: total ? `${Math.floor(100 * part)}%` : '', detail: `${mb(done)}${total ? ` of ${mb(total)}` : ''} MB\nThis happens once`, step: 1, part: part * .8 };
  }
  if (s.stage === 'model') return { title: 'Starting the speech model', detail: `Running on the ${s.model.device === 'cuda' ? 'graphics card' : 'processor'}`, step: 1, part: .8 };
  if (s.stage === 'voices') { const n = s.people.filter(p => p.found).length; return { title: 'Finding who talked when', number: `${n}/${s.people.length}`, detail: s.turn ? `Listening to ${s.turn}` : 'Listening', step: 1, part: .8 + .2 * n / Math.max(1, s.people.length) }; }
  if (s.stage === 'writing') return { title: 'Writing it down', number: `${s.percent}%`, detail: `${left(s.left)}\n${lines ? `${some(lines, 'line')} so far` : 'The first lines are on their way'}`, step: 2, part: s.percent / 100 };
  if (s.stage === 'failed') return { title: 'The transcript stopped', detail: s.error, step: 2, part: 0 };
  return { title: 'All written down', number: String(lines), detail: `${lines === 1 ? 'line' : 'lines'} from ${some(s.people.length, 'player')}${s.logs ? `\n${some(s.logs, 'game log')} found` : ''}`, step: 3, part: 1 };
}

// The short text beside a player's name.
export function playerNote(p, stage, turn) {
  const talked = p.blocks.reduce((n, [a, b]) => n + b - a, 0);
  if (stage === 'recording') {
    if (p.lost > 50 && p.lost > .02 * (p.packets + p.lost)) return { text: 'Sound is breaking up', bad: true };
    return { text: !p.blocks.length ? 'Nothing heard yet' : p.talking ? 'Talking' : `Talked ${clock(talked)}`, on: p.talking };
  }
  if (stage === 'voices') return { text: p.found ? `Talked ${clock(talked)}` : turn === p.name ? 'Listening' : 'Next', on: turn === p.name && !p.found };
  if (stage === 'writing' || stage === 'ready' || stage === 'failed') return { text: some(p.lines, 'line'), on: stage === 'writing' && turn === p.name };
  return { text: talked ? `Talked ${clock(talked)}` : '' };
}
