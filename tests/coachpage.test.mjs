import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { coach } from '../site/coach/coach.js';
import { cues, paced, partAt, scene, textOf } from '../site/coach/stage.js';
import { buildCharge } from '../site/room/charge.js';
import { DEMO_LAG, demoLog, demoSegments } from '../site/room/demo.js';
import { matchRoster } from '../site/room/import.js';
import { parseLog } from '../site/room/log.js';

const segments = demoSegments(), log = parseLog(demoLog());
const game = { log, charge: buildCharge(log), roster: matchRoster([...new Set(segments.map(s => s.speaker))], log), team: 'Harbor', offset: -DEMO_LAG };
const reports = { coach: coach({ segments, game, map: 'Ilios' }), 'voice-only': coach({ segments, map: 'Ilios' }) };

test('every spoken part has something to show', () => {
  for (const r of Object.values(reports)) for (const p of r.script) {
    const s = scene(r, p.about);
    assert.ok(s.title && s.key, JSON.stringify(p.about));
    assert.ok(textOf(p) || p.clip?.voices.length > 2, JSON.stringify(p));
  }
});

test('sound is used only when it says the same words', () => {
  const script = [{ say: 'One.' }, { clip: { text: 'Go now.' } }, { say: 'Two.' }], parts = [{ from: 0, to: 1 }, null, { from: 1.3, to: 2 }];
  assert.deepEqual(cues(script, parts), [{ from: 0, to: 1 }, { from: 1, to: 1 }, { from: 1.3, to: 2 }]);
  assert.ok(cues(script, { script: ['One.', 'Go now.', 'Two.'], parts }));
  assert.equal(cues(script, { script: ['One.', 'Go now.', 'Three.'], parts }), null);
  assert.equal(cues(script, parts.slice(1)), null);
  assert.equal(cues(script, null), null);
  const list = cues(script, parts);
  assert.deepEqual([0, .9, 1.1, 1.5, 99].map(t => partAt(list, t)), [0, 0, 1, 2, 2]);
});

test('without sound every part stays long enough to read', () => {
  for (const { script } of Object.values(reports)) paced(script).forEach((t, i) => assert.ok(t.to - t.from >= Math.max(1.8, textOf(script[i]).split(' ').length * .25)));
});

test('the example sound matches what the coach says now (python tools/coach_sample.py makes it again)', () => {
  for (const [name, r] of Object.entries(reports)) {
    const times = JSON.parse(readFileSync(new URL(`../site/coach/sample/${name}.times.json`, import.meta.url), 'utf8'));
    assert.deepEqual(times.script, r.script.map(textOf), name);
    assert.ok(cues(r.script, times), name);
  }
});
