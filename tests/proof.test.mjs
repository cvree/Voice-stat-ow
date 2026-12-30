import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EVENINGS, NEED, progress, verdict } from '../site/coach/proof.js';

test('nothing is decided before both sides have enough chances', () => {
  assert.deepEqual([verdict({ hit: 0, n: 39 }, { hit: 40, n: 40 }).state, verdict({ hit: 0, n: 39 }, { hit: 40, n: 40 }).need], ['counting', 1]);
  assert.equal(verdict({ hit: 0, n: 0 }, { hit: 0, n: 0 }).state, 'counting');
  // Ten maps on two evenings are two opponents.
  const maps = (hit, nights) => Array.from({ length: 10 }, (_, i) => ({ hit, n: 4, evening: i % nights })), of = nights => verdict({ hit: 10, n: 40, maps: maps(1, nights) }, { hit: 30, n: 40, maps: maps(3, nights) });
  assert.deepEqual([of(2).state, of(2).needEvenings, of(2).need], ['counting', 4, 0]);
  assert.deepEqual([of(4).state, of(4).needEvenings], ['improved', 0]);
});

test('a clear change is named, a small one is not, and the interval says why', () => {
  const up = verdict({ hit: 16, n: 40 }, { hit: 29, n: 40 });
  assert.equal(up.state, 'improved');
  assert.ok(up.low > 0 && up.low < .325 && up.high > .325 && up.high < 1);
  assert.equal(verdict({ hit: 29, n: 40 }, { hit: 16, n: 40 }).state, 'worse');
  const near = verdict({ hit: 16, n: 40 }, { hit: 20, n: 40 });
  assert.ok(near.state === 'same' && near.low < 0 && near.high > 0);
  assert.equal(verdict({ hit: 29, n: 40 }, { hit: 16, n: 40 }, { better: 'less' }).state, 'improved');
  for (const [a, b] of [[0, 0], [40, 40]]) assert.equal(verdict({ hit: a, n: 40 }, { hit: b, n: 40 }).state, 'same');
  assert.equal(verdict({ hit: 0, n: 40 }, { hit: 40, n: 40 }).state, 'improved');
});

test('one great map does not prove what eight steady ones do', () => {
  const maps = hits => hits.map(hit => ({ hit, n: 5 })), side = hits => ({ hit: hits.reduce((a, b) => a + b), n: hits.length * 5, maps: maps(hits) });
  const before = side([2, 2, 2, 2, 2, 2, 2, 2]);
  assert.equal(verdict(before, side([4, 4, 3, 4, 3, 4, 3, 4])).state, 'improved');
  assert.equal(verdict(side([5, 0, 5, 0, 5, 1, 0, 0]), side([5, 5, 0, 5, 5, 0, 5, 4])).state, 'same');
});

/* ---------- One player's maps ---------- */
const map = (i, hit, n, job = null, picked = false) => ({ id: `m${String(i).padStart(3, '0')}`, at: `2026-01-01T${String(i).padStart(3, '0')}`, counts: n ? { answer: { hit, n } } : {}, job: job && { id: job }, picked });

test('the maps that made the coach pick the job are left out, and older ones are the starting number', () => {
  const old = Array.from({ length: 10 }, (_, i) => map(i, 2, 4)), bad = [map(10, 0, 5), map(11, 0, 5, 'answer', true)], after = Array.from({ length: 10 }, (_, i) => map(12 + i, 4, 4, 'answer'));
  const p = progress([...old, ...bad, ...after], 'answer');
  assert.deepEqual([p.phase, p.before, p.now, p.state], ['coach', { hit: 20, n: 40 }, { hit: 40, n: 40 }, 'improved']);
  assert.deepEqual(p.maps, { before: old.map(m => m.id), now: after.map(m => m.id), stick: [] });
  // In any order, and with a map sent twice.
  assert.deepEqual(progress([...after, ...bad, ...old, ...after], 'answer'), p);
  // Without older maps the first ones after the pick are the starting number, never the bad ones.
  const fresh = progress([...bad, ...after.slice(0, 4)], 'answer');
  assert.deepEqual([fresh.phase, fresh.before, fresh.need], ['start', { hit: 16, n: 16 }, 24]);
  assert.deepEqual([progress([], 'answer').phase, progress([], 'answer').need], ['start', NEED]);
});

test('between looks nothing changes, and no chance in a map is no miss', () => {
  const old = Array.from({ length: 10 }, (_, i) => map(i, 2, 4)), pick = [map(10, 0, 10, 'answer', true)], after = n => Array.from({ length: n }, (_, i) => map(11 + i, i % 3 ? 2 : 3, i % 2 ? 0 : 4, 'answer'));
  assert.deepEqual([progress([...old, ...pick, ...after(18)], 'answer').state, progress([...old, ...pick, ...after(18)], 'answer').need], ['counting', 4]);
  const look = progress([...old, ...pick, ...after(20)], 'answer'), later = progress([...old, ...pick, ...after(24)], 'answer');
  assert.deepEqual([look.state, later.state, later.low], ['same', 'same', look.low]);
  assert.equal(later.need, 80 - later.now.n);
});

test('after the job moves on, the coach checks if it stuck', () => {
  const old = Array.from({ length: 10 }, (_, i) => map(i, 1, 4)), pick = [map(10, 0, 10, 'answer', true)], good = Array.from({ length: 10 }, (_, i) => map(11 + i, 4, 4, 'answer'));
  const then = (hit, n) => progress([...old, ...pick, ...good, map(21, 4, 4, 'when', true), ...Array.from({ length: n }, (_, i) => map(22 + i, hit, 4, 'when'))], 'answer');
  assert.deepEqual([then(4, 3).phase, then(4, 3).stick, then(4, 3).need], ['stick', { hit: 12, n: 12, state: 'counting' }, 28]);
  assert.equal(then(4, 10).stick.state, 'held');
  assert.equal(then(1, 10).stick.state, 'lost');
  assert.deepEqual(then(1, 10).now, { hit: 40, n: 40 });
  assert.deepEqual([then(4, 3).maps.now, then(4, 3).maps.stick], [good.map(m => m.id), ['m022', 'm023', 'm024']]);
  // A map without a chance is not one that was counted.
  assert.deepEqual(progress([...pick, map(11, 1, 2, 'answer'), map(12, 0, 0, 'answer')], 'answer').maps.before, ['m011']);
});

/* ---------- Played out many times, with the coach's own way of picking a job ---------- */
function dice(seed) {
  const next = () => { seed = seed + 0x6D2B79F5 >>> 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  return { next, normal: () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next()) };
}
const ids = ['when', 'where', 'if', 'warn', 'answer', 'prompt', 'own', 'speak'];
// Four maps an evening. night: how much an evening's opponent and mood move the share, in logits. .5 turns 40% into 29 to 52% on most
// evenings, .8 into 23 to 60%. streak: some maps are on another hero, with another share.
function season(d, { share, after = share, night, per = [3, 8], old = 6, more = 12, hero = 0 }) {
  const maps = []; let job = null, first = null, mood = 0, on = 1;
  for (let i = 0; i < (old + more) * 4; i++) {
    if (i % 4 === 0) mood = night * d.normal();
    if (d.next() < 1 / 8) on = -on;
    const counts = Object.fromEntries(ids.map(id => {
      const p = first?.id === id ? after : share, here = 1 / (1 + Math.exp(-Math.log(p / (1 - p)) - mood - .3 * d.normal() - hero * on));
      const n = per[0] + Math.floor(d.next() * (per[1] - per[0] + 1)); let hit = 0;
      for (let j = 0; j < n; j++) hit += d.next() < here;
      return [id, { n, hit }];
    }));
    maps.push({ id: `${1000 + i}`, at: new Date(Date.UTC(2026, 0, 1 + 2 * Math.floor(i / 4), 18, i % 4 * 30)).toISOString(), hero: hero && on < 0 ? 'Ana' : 'Kiriko', counts, job: null, picked: false });
    if (i < old * 4) continue;
    const recent = id => { let n = 0, hit = 0; for (let j = i; j >= 0 && i - j <= 10 && n < 10; j--) { n += maps[j].counts[id].n; hit += maps[j].counts[id].hit; } return hit / n; };
    if (job && recent(job) >= .7) job = null;
    if (!job) { job = ids.filter(id => id !== first?.id).sort((a, b) => recent(a) - recent(b))[0]; first ??= { id: job, at: i }; maps[i].picked = true; }
    maps[i].job = { id: job };
  }
  return { maps, id: first.id, at: first.at };
}
function play(options, times) {
  const d = dice(20261229), seen = { improved: 0, worse: 0, same: 0, counting: 0 };
  for (let i = 0; i < times; i++) { const { maps, id } = season(d, options); seen[progress(maps, id).state]++; }
  return Object.fromEntries(Object.entries(seen).map(([k, n]) => [k, 100 * n / times]));
}
const NULLS = [['calm evenings', { night: 0 }], ['evenings of .5', { night: .5 }], ['evenings of .8', { night: .8 }], ['evenings of .5, 12 to 25 chances a map', { night: .5, per: [12, 25] }], ['evenings of .8, 12 to 25 chances a map', { night: .8, per: [12, 25] }],
  ['evenings of .8, no older maps', { night: .8, old: 0, more: 18 }], ['two heroes, 30% and 50%', { night: .5, hero: .42 }]];

test('when nothing changed, Improved comes up in about 5 of 100 at most, also when evenings differ a lot', t => {
  for (const [name, options] of NULLS) {
    const r = play({ share: .4, ...options }, 600);
    t.diagnostic(`${name}: ${r.improved.toFixed(1)}% improved, ${r.worse.toFixed(1)}% worse`);
    const most = options.night > .5 ? 7 : 5;
    assert.ok(r.improved <= most && r.worse <= most, JSON.stringify({ name, r }));
  }
});

test('a job is picked after bad fights, and that alone never looks like getting better', t => {
  const d = dice(7), rate = c => c.hit / c.n; let bad = 0, start = 0, now = 0;
  for (let i = 0; i < 500; i++) {
    const { maps, id, at } = season(d, { night: .5, share: .5 }), p = progress(maps, id);
    bad += rate(maps[at].counts[id]) / 500; start += rate(p.before) / 500; now += rate(p.now) / 500;
  }
  t.diagnostic(`true share 50%. The map it was picked on ${(100 * bad).toFixed(0)}%, starting number ${(100 * start).toFixed(0)}%, now ${(100 * now).toFixed(0)}%`);
  assert.ok(bad < .4 && start > .47 && start < .54 && Math.abs(now - .5) < .025);
});

test('a real change from 40 to 70 in 100 is found more often than not, unless evenings differ a lot', t => {
  for (const [night, least] of [[0, 80], [.3, 70], [.5, 60], [.8, 35]]) {
    const one = play({ more: 5, night, share: .4, after: .7 }, 300), all = play({ night, share: .4, after: .7 }, 300);
    t.diagnostic(`evenings of ${night}: ${one.improved.toFixed(0)}% found after 5 evenings, ${all.improved.toFixed(0)}% after 12`);
    assert.ok(all.improved >= least && all.worse === 0, JSON.stringify(all));
  }
});

test('a new player who gets better at once is not called worse, but it cannot be proven either', t => {
  const r = play({ old: 0, more: 18, night: .3, share: .4, after: .7 }, 500);
  t.diagnostic(`no older maps: ${r.improved.toFixed(1)}% improved, ${r.worse.toFixed(1)}% worse`);
  assert.ok(r.worse <= 5);
});

/* ---------- Faults a reviewer found ---------- */
const day = (i, hit, n, more = {}) => ({ id: `d${100 + i}`, at: new Date(Date.UTC(2026, 0, 1 + i, 20)).toISOString(), hero: 'Ana', fights: 10, counts: { when: { hit, n }, answer: { hit, n } }, job: null, picked: false, ...more });
const run = (from, length, hit, n, more) => Array.from({ length }, (_, i) => day(from + i, hit, n, more)), job = id => ({ job: { id } });

test('planning only the easy fights is not getting better', () => {
  // Three good plans a map before and after. Only the other seven are gone.
  const quiet = id => progress([...run(0, 6, 3, 10), day(6, 0, 10, { ...job(id), picked: true }), ...run(7, 14, 3, 3, job(id))], id);
  assert.deepEqual([quiet('when').state, quiet('when').why], ['same', 'fewer']);
  // Nobody can choose how often they are named, so there the share is enough.
  assert.equal(quiet('answer').state, 'improved');
  assert.equal(progress([...run(0, 6, 3, 10), day(6, 0, 10, { ...job('when'), picked: true }), ...run(7, 6, 8, 10, job('when'))], 'when').state, 'improved');
  // Many more plans, a few of them worse, is not getting worse either.
  assert.equal(verdict({ hit: 36, n: 40, maps: run(0, 8, 0, 5).map((m, i) => ({ hit: i < 4 ? 4 : 5, n: 5, fights: 10 })) }, { hit: 48, n: 80, maps: run(0, 8, 0, 5).map(() => ({ hit: 6, n: 10, fights: 10 })) }, { yours: true }).why, 'fewer');
});

test('other heroes are another starting point', () => {
  const on = hero => progress([...run(0, 6, 2, 10), day(6, 0, 10, { ...job('answer'), picked: true }), ...run(7, 6, 8, 10, { ...job('answer'), hero })], 'answer');
  assert.deepEqual([on('Ana').state, on('Mercy').state, on('Mercy').why], ['improved', 'same', 'heroes']);
});

test('enough chances from too few evenings ask for more evenings', () => {
  const night = (i, k, hit, n, more) => ({ ...day(i, hit, n, more), id: `d${100 + i}-${k}`, at: new Date(Date.UTC(2026, 0, 1 + i, 20, k * 25)).toISOString() });
  const p = progress([0, 1, 2].flatMap(k => night(0, k, 5, 15)), 'answer');
  assert.deepEqual([p.state, p.before, p.needEvenings, p.need], ['counting', { hit: 15, n: 45 }, EVENINGS - 1, 1]);
  // Past midnight is the same evening.
  const late = [day(0, 5, 20), { ...day(1, 5, 20), at: '2026-01-02T00:30:00.000Z' }].map((m, i) => i ? m : { ...m, at: '2026-01-01T22:30:00.000Z' });
  assert.equal(progress(late, 'answer').needEvenings, EVENINGS - 1);
});

test('a job whose first evening was deleted still knows where it began', () => {
  // Picked on a map that is gone. The map after it is as bad, and must not become the starting number.
  const maps = [...run(0, 6, 5, 10, job('if')), day(8, 0, 10, job('answer')), ...run(9, 6, 5, 10, job('answer'))], p = progress(maps, 'answer');
  assert.ok(!p.maps.before.includes('d108') && p.state === 'same' && p.before.hit === 20, JSON.stringify(p));
});
