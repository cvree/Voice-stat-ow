#!/usr/bin/env node
// Learns site/odds/model.js from Parsertime's open scrim dataset (MIT, copyright 2025 lux.dev).
//   git clone https://github.com/luxdotdev/dataset
//   node tools/odds.mjs dataset/ptime-pscale-prod-anonymized-2025-12-01 > site/odds/model.js
// Only totals are written: no player, team or scrim from the dataset is in the result.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { findFights } from '../site/room/log.js';
import { SIZE, NUMBERS, RULES, features, chance, moments, numbers, addUp } from '../site/odds/odds.js';

const dir = process.argv[2];
if (!dir) { console.error('Give the folder with the CSV files.'); process.exit(1); }
const say = (...x) => console.error(...x);

function table(name) {
  const [head, ...rows] = readFileSync(join(dir, `${name}.csv`), 'utf8').trim().split(/\r?\n/), keys = head.split(',');
  return rows.map(row => {
    const cells = row.includes('"') ? [...row.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map(m => m[1] ?? m[2]) : row.split(',');
    return Object.fromEntries(keys.map((k, i) => [k, cells[i]]));
  });
}

/* ---------- The CSV rows as the same log the site reads ---------- */
const maps = new Map();
for (const r of table('MatchStart')) if (r.MapDataId) {
  if (maps.has(r.MapDataId)) { maps.get(r.MapDataId).twice = true; continue; }
  maps.set(r.MapDataId, { scrim: r.scrimId, map: r.map_name, mode: r.map_type, teams: [r.team_1_name, r.team_2_name], events: [], rounds: [] });
}
const total = maps.size;
const ORDER = { round_start: -1, hero_spawn: 0, hero_swap: 1, ultimate_charged: 2, ultimate_start: 3, ultimate_end: 4 };
const who = (r, a) => ({ team: r[`${a}_team`], player: r[`${a}_name`] ?? r[`${a}_player`], hero: r[`${a}_hero`] });
const load = (name, make) => { for (const r of table(name)) maps.get(r.MapDataId)?.events.push({ t: Number(r.match_time), at: Number(r.match_time), ...make(r) }); };
load('Kill', r => ({ type: 'kill', ...who(r, 'attacker'), victim: who(r, 'victim') }));
load('MercyRez', r => ({ type: 'mercy_rez', ...who(r, 'resurrecter'), victim: who(r, 'resurrectee') }));
for (const [name, type] of [['UltimateCharged', 'ultimate_charged'], ['UltimateStart', 'ultimate_start'], ['UltimateEnd', 'ultimate_end'], ['HeroSpawn', 'hero_spawn'], ['HeroSwap', 'hero_swap']])
  load(name, r => ({ type, ...who(r, 'player'), copied: Boolean(r.hero_duplicated && r.hero_duplicated !== '0') }));
for (const r of table('RoundStart')) maps.get(r.MapDataId)?.rounds.push({ round: Number(r.round_number), t: Number(r.match_time), at: Number(r.match_time) });
load('RoundStart', () => ({ type: 'round_start' }));
for (const r of table('MatchEnd')) { const m = maps.get(r.MapDataId); if (m) m.score = [Number(r.team_1_score), Number(r.team_2_score)]; }

const seen = new Set(), logs = [];
for (const m of maps.values()) {
  m.events.sort((a, b) => a.t - b.t || (ORDER[a.type] ?? 5) - (ORDER[b.type] ?? 5)); m.rounds.sort((a, b) => a.t - b.t);
  const kills = m.events.filter(e => e.type === 'kill'), people = new Map();
  for (const e of m.events) if (e.player && m.teams.includes(e.team) && !people.has(e.player)) people.set(e.player, { name: e.player, team: e.team, heroes: [] });
  m.players = [...people.values()];
  // Both teams often upload the same scrim. The same first kills mean the same map.
  const print = m.map + kills.slice(0, 15).map(k => k.player + k.victim.player).join();
  if (m.twice || kills.length < 20 || m.players.length < 10 || m.players.length > 12 || seen.has(print)) continue;
  seen.add(print); m.fights = findFights(m); logs.push(m);
}
const fights = logs.reduce((n, m) => n + m.fights.length, 0), scrims = [...new Set(logs.map(m => m.scrim))];
say(`${total} maps in the files, ${logs.length} kept, ${fights} fights, ${scrims.length} scrims`);

/* ---------- Win chance ---------- */
// Each fight is looked at every 2 seconds, from 12 seconds before the first death until 15 seconds after the last.
// Each fight weighs the same however long it was. Draws are left out.
function looks(log) {
  const out = [];
  for (const m of moments(log)) {
    if (m.winner === null) continue;
    const mine = [];
    m.list.forEach((s, i) => {
      const end = m.list[i + 1]?.t ?? m.fight.t1 + RULES.quiet, kill = m.list.slice(0, i + 1).findLast(x => x.kind === 'kill')?.t;
      for (let t = s.t; t === s.t || t < end; t += 2) mine.push({ ...s, t, quiet: kill === undefined ? 0 : t - kill, hot: t - s.t > RULES.recent ? [0, 0] : s.hot });
    });
    for (const s of mine) out.push({ x: features(s), y: m.winner === 0 ? 1 : 0, k: 1 / mine.length, s });
  }
  return out;
}
const isTest = new Map(scrims.map((s, i) => [s, i % 5 === 0]));
const train = [], test = [];
for (const m of logs) (isTest.get(m.scrim) ? test : train).push(...looks(m));

function fit(rows) {
  let w = new Array(SIZE).fill(0);
  for (let step = 0; step < 12; step++) {
    const g = new Array(SIZE).fill(0), H = Array.from({ length: SIZE }, (_, i) => { const r = new Array(SIZE).fill(0); r[i] = 1; return r; });
    w.forEach((v, i) => { g[i] -= v; });
    for (const { x, y, k } of rows) {
      const on = []; let z = 0;
      for (let i = 0; i < SIZE; i++) if (x[i]) { on.push(i); z += x[i] * w[i]; }
      const p = 1 / (1 + Math.exp(-z));
      for (const i of on) { g[i] += k * (y - p) * x[i]; for (const j of on) H[i][j] += k * p * (1 - p) * x[i] * x[j]; }
    }
    // Solve H d = g.
    for (let i = 0; i < SIZE; i++) {
      for (let r = 0; r < SIZE; r++) if (r !== i) { const f = H[r][i] / H[i][i]; if (f) { for (let c = i; c < SIZE; c++) H[r][c] -= f * H[i][c]; g[r] -= f * g[i]; } }
    }
    w = w.map((v, i) => v + g[i] / H[i][i]);
  }
  return w;
}
const half = fit(train);
const score = (rows, p) => { let s = 0, k = 0; for (const r of rows) { s += r.k * (p(r) - r.y) ** 2; k += r.k; } return s / k; };
const flat = fit(train.map(r => ({ ...r, x: r.x.map((v, i) => i < SIZE - 6 ? v : 0) }))); // deaths only
const bins = Array.from({ length: 10 }, () => [0, 0, 0]);
for (const r of test) for (const side of [0, 1]) { const p = side ? 1 - chance(r.s, half) : chance(r.s, half), y = side ? 1 - r.y : r.y, b = bins[Math.min(9, Math.floor(p * 10))]; b[0] += r.k * p; b[1] += r.k * y; b[2] += r.k; }
const checked = bins.map(([p, y, k]) => [Math.round(1000 * p / k) / 10, Math.round(1000 * y / k) / 10]);
const right = test.reduce((s, r) => s + r.k * ((chance(r.s, half) > .5) === (r.y === 1) ? 1 : 0), 0) / test.reduce((s, r) => s + r.k, 0);
say('held-out scrims: squared error', score(test, r => chance(r.s, half)).toFixed(4), 'deaths only', score(test, r => chance(r.s, flat)).toFixed(4), 'coin', .25, 'favourite right', right.toFixed(3));
say('said / happened', checked.map(b => b.join(' / ')).join('   '));
const w = fit([...train, ...test]).map(v => Math.round(v * 1e4) / 1e4);

// How often each situation really came up, and who won. Counted once a fight, right as it happened.
const seenAt = {};
for (const m of logs) for (const f of moments(m)) {
  if (f.winner === null) continue;
  const had = new Set();
  for (const s of f.list) for (const side of [0, 1]) {
    if (s.kind !== 'open' && s.kind !== 'kill') continue;
    const o = 1 - side, key = `${s.lost[side]}${s.lost[o]}${Math.max(-2, Math.min(2, s.ups[side] - s.ups[o]))}`;
    if (had.has(side + key)) continue;
    had.add(side + key); const c = seenAt[key] ??= [0, 0]; c[1]++; if (f.winner === side) c[0]++;
  }
}

/* ---------- What real teams do ---------- */
const groups = new Map(), single = [];
for (const m of logs) for (const team of m.teams) {
  const mine = numbers(m, team), names = m.players.filter(p => p.team === team).map(p => p.name), list = groups.get(m.scrim) ?? groups.set(m.scrim, []).get(m.scrim);
  const f = m.fights.filter(x => x.winner !== null); mine.win = [f.filter(x => x.winner === team).length, f.length];
  if (m.score && m.score[0] !== m.score[1]) mine.map = [m.teams[m.score[0] > m.score[1] ? 0 : 1] === team ? 1 : 0, 1];
  single.push(mine);
  let g = list.find(x => names.filter(n => x.names.has(n)).length >= 4);
  if (!g) list.push(g = { names: new Set(names), maps: [] });
  g.maps.push(mine);
}
const nights = [...groups.values()].flat(), value = (list, id) => { const v = addUp(list)[id]; return v?.[1] ? v[0] / v[1] : null; };
const ladder = list => { const s = list.filter(v => v !== null).sort((a, b) => a - b); return Array.from({ length: 41 }, (_, i) => Math.round(1000 * s[Math.round(i * (s.length - 1) / 40)]) / 1000); };
function link(pairs) {
  const p = pairs.filter(([a, b]) => a !== null && b !== null), n = p.length, mx = p.reduce((s, v) => s + v[0], 0) / n, my = p.reduce((s, v) => s + v[1], 0) / n;
  let a = 0, b = 0, c = 0; for (const [x, y] of p) { a += (x - mx) * (y - my); b += (x - mx) ** 2; c += (y - my) ** 2; }
  return Math.round(100 * a / Math.sqrt(b * c)) / 100;
}
const long = nights.filter(g => g.maps.length >= 4), odd = g => g.maps.filter((_, i) => i % 2), even = g => g.maps.filter((_, i) => !(i % 2));
const bars = Object.fromEntries(Object.keys(NUMBERS).map(id => [id, {
  one: ladder(single.map(m => value([m], id))), night: ladder(nights.filter(g => g.maps.length >= 3).map(g => value(g.maps, id))),
  // Does it stay the same from map to map, and does it go with winning fights, and whole maps, on the other maps that night?
  repeats: link(long.map(g => [value(odd(g), id), value(even(g), id)])),
  wins: link(long.flatMap(g => [[value(odd(g), id), value(even(g), 'win')], [value(even(g), id), value(odd(g), 'win')]])),
  maps: link(long.flatMap(g => [[value(odd(g), id), value(even(g), 'map')], [value(even(g), id), value(odd(g), 'map')]]))
}]));
for (const [id, b] of Object.entries(bars)) say(id.padEnd(9), 'middle', b.one[20], 'repeats', b.repeats, 'wins fights', b.wins, 'wins maps', b.maps);

console.log(`// GENERATED by tools/odds.mjs from Parsertime's open scrim dataset of December 1, 2025. Do not edit.
// github.com/luxdotdev/dataset, MIT, copyright 2025 lux.dev. Totals only: nobody in the dataset is named here.
export const FROM = ${JSON.stringify({ maps: logs.length, fights, scrims: scrims.length, nights: long.length })};
export const WEIGHTS = ${JSON.stringify(w)};
// Said and happened, in percent, on ${[...isTest.values()].filter(Boolean).length} scrims it had not learned from.
export const CHECKED = ${JSON.stringify(checked)};
// "lost, their lost, ult edge": [won, seen]
export const SEEN = ${JSON.stringify(Object.fromEntries(Object.entries(seenAt).filter(([, v]) => v[1] >= 100).sort()))};
export const BARS = {
${Object.entries(bars).map(([id, b]) => `  ${id}: ${JSON.stringify(b)}`).join(',\n')}
};`);
