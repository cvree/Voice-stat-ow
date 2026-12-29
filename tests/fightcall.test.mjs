import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildWords } from '../site/room/words.js';
import { readCall } from '../site/room/calls.js';
import { readFight } from '../site/coach/fightcall.js';

const words = buildWords();
const ours = new Set(['Orisa', 'Sojourn', 'Torbjörn', 'Baptiste', 'Lúcio', 'Winston']), theirs = new Set(['Reinhardt', 'Symmetra', 'Soldier: 76', 'Ana', 'Genji', 'Brigitte']);
const read = text => readFight(text, readCall({ speaker: 'x', start: 0, end: 2, text }, { ours, theirs, own: 'Lúcio' }, words));
const parts = text => read(text).parts.join(' ');

test('the four parts of a fight call are read from the way players talk', () => {
  for (const [text, want] of [
    ['I can fight main.', 'where'],
    ['Let\'s play high ground left.', 'where'],
    ['Soj, come top.', 'where'],
    ['We\'re kiting main.', 'what where'],
    ['We\'re going to go upstairs.', 'where'],
    ['When Rein swings I jump.', 'when'],
    ['As soon as they use suzu we go.', 'when'],
    ['Wait for the dash.', 'when'],
    ['Overclock on my call.', 'what when'],
    ['When they sym wall, I\'m molten core.', 'what when'],
    ['If they use an ult here I\'m popping mine.', 'when if'],
    ['If they peek top, we push main.', 'where if'],
    ['If he comes alone we can push him.', 'if'],
    ['If it\'s bad we just leave.', 'if'],
    ['Back out if Winston dies.', 'if'],
    ['I\'m saving overclock.', 'what'],
    ['Overclock first, beat for shatter.', 'what'],
    ['Just peel and we win.', 'what']
  ]) assert.equal(parts(text), want, text);
});

test('talk that only sounds like a plan earns nothing', () => {
  for (const text of ['All right, nice.', 'Right now I\'m dead.', 'He\'s top right.', 'Genji is on high ground.', 'One left.', 'Our main tank is low.', 'They used blade after that.', 'When did he use that?',
    'I want to play right side I think, or main, I don\'t know.', 'Good point.', 'Nice, nice.', 'What if they come left?', 'High noon is up.', 'If you say so.', 'My bad.'])
    assert.equal(parts(text), '', text);
});

test('a count, a promise and a question are each their own thing', () => {
  assert.ok(read('Three, two, one, go.').count && read('Going in three.').count);
  assert.ok(!read('Blade in ten.').count);
  assert.ok(read('I\'m going to stop the Rein from getting through.').commit && read('Pocket me.').commit);
  assert.ok(read('Where do you want to fight?').ask && read('Call when you want.').ask && read('What\'s the plan?').ask);
  assert.ok(!read('Where is he?').ask);
});

// 309 made-up callouts, labelled before the reader saw them. Rules were tuned on the "tune" half only. The "held" half was
// then measured once, so its numbers are the honest ones. Raise a floor when the reader improves; do not tune on "held".
const FLOOR = { // part: [tune precision, tune recall, held precision, held recall]
  what: [.94, .91, .81, .6], when: [.94, 1, .95, .82], where: [1, 1, .88, .95], if: [1, 1, .92, 1]
};
test('the reader stays as accurate as it was on labelled callouts', () => {
  const lines = JSON.parse(readFileSync(new URL('./callouts.json', import.meta.url))), all = new Set(words.heroes.values());
  const got = new Map(lines.map(l => [l, readFight(l.text, readCall({ speaker: 'x', start: 0, end: 2, text: l.text }, { ours: all, theirs: all, own: null }, words)).parts]));
  for (const [part, floor] of Object.entries(FLOOR)) for (const [i, set] of ['tune', 'held'].entries()) {
    const mine = lines.filter(l => l.set === set), said = mine.filter(l => l.parts.includes(part)), found = mine.filter(l => got.get(l).includes(part)), right = found.filter(l => l.parts.includes(part)).length;
    assert.ok(right / found.length >= floor[i * 2], `${set} ${part}: ${right} of ${found.length} found were right`);
    assert.ok(right / said.length >= floor[i * 2 + 1], `${set} ${part}: found ${right} of ${said.length}`);
  }
});
