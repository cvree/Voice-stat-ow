import assert from 'node:assert/strict';
import { test } from 'node:test';
import { headline, playerNote, ultsIn } from '../site/live/view.js';
import { sample } from '../site/live/sample.js';

test('ult names are picked out of a line, everyday words are not', () => {
  assert.deepEqual(ultsIn('They used blade. They have nano.'), [{ text: 'They used ' }, { text: 'blade', hero: 'Genji' }, { text: '. They have ' }, { text: 'nano', hero: 'Ana' }, { text: '.' }]);
  assert.deepEqual(ultsIn('Copy, behind the walls.'), [{ text: 'Copy, behind the walls.' }]);
  assert.equal(ultsIn('Lúcio beat, ﬁne').map(p => p.text).join(''), 'Lúcio beat, ﬁne');
  assert.deepEqual(ultsIn(''), [{ text: '' }]);
});

const state = more => ({ stage: 'writing', people: [], percent: 40, left: 170, length: 0, logs: 0, model: null, turn: null, ...more });
test('the headline says what is happening and never guesses the time left', () => {
  assert.equal(headline(state(), 12).detail, 'About 3 minutes left\n12 lines so far');
  assert.match(headline(state({ left: null }), 1).detail, /^Working out how long this takes\n1 line so far/);
  assert.equal(headline(state({ stage: 'model', model: { state: 'download', done: 121e6, total: 484e6 } }), 0).number, '25%');
  assert.equal(headline(state({ stage: 'model', model: { state: 'download', done: 5e6, total: 0 } }), 0).detail, '5 MB\nThis happens once');
  assert.equal(headline(state({ stage: 'failed', error: 'The recording is safe.' }), 0).detail, 'The recording is safe.');
});

test('a player whose sound arrives broken is pointed out while recording', () => {
  const p = { name: 'Bee', blocks: [], packets: 100, lost: 60, lines: 0 };
  assert.deepEqual(playerNote(p, 'recording'), { text: 'Sound is breaking up', bad: true });
  assert.equal(playerNote({ ...p, lost: 0 }, 'recording').text, 'Nothing heard yet');
});

test('the example goes through every stage and ends with every line', async () => {
  const stages = [], seen = [];
  await new Promise(done => sample((type, data) => {
    if (type === 'line') seen.push(data);
    else { if (stages.at(-1) !== data.stage) stages.push(data.stage); if (data.stage === 'ready') done(data); }
  }, fn => setImmediate(fn))).then(() => {});
  assert.deepEqual(stages, ['recording', 'model', 'voices', 'writing', 'ready']);
  assert.ok(seen.length > 70);
});
