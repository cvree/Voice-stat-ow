// A made-up scrim. Every name, kill and line is fictional. The log uses the real ScrimTime row format so the
// demo goes through exactly the same reader, charge rebuild and grader as a real map.
const US = 'Harbor', THEM = 'Voltage';
// name, team, hero, damage per second, healing per second, ult cost
const PLAYERS = [
  ['Rook', US, 'Winston', 26, 0, 2500], ['Sable', US, 'Tracer', 24, 0, 2050], ['Quill', US, 'Sojourn', 25, 0, 2350], ['Mira', US, 'Kiriko', 7, 22, 2750], ['Bell', US, 'Lúcio', 8, 20, 2900],
  ['Oxide', THEM, 'Reinhardt', 24, 0, 2450], ['Fenn', THEM, 'Genji', 25, 0, 2250], ['Cole', THEM, 'Cassidy', 23, 0, 2700], ['Vesper', THEM, 'Ana', 6, 24, 2400], ['Thorn', THEM, 'Brigitte', 6, 21, 2800]
];
const ROUND_TWO = 262;
const KILLS = [ // time, killer, victim, ability
  [41, 'Sable', 'Vesper', 'Primary Fire'], [44, 'Rook', 'Cole', 'Primary Fire'], [49, 'Quill', 'Thorn', 'Secondary Fire'],
  [101, 'Fenn', 'Mira', 'Dragonblade'], [102.6, 'Fenn', 'Quill', 'Dragonblade'], [105, 'Oxide', 'Rook', 'Primary Fire'], [109, 'Cole', 'Sable', 'Primary Fire'],
  [152, 'Quill', 'Vesper', 'Overclock'], [154, 'Quill', 'Cole', 'Overclock'], [158, 'Rook', 'Fenn', 'Primary Fire'], [161, 'Oxide', 'Sable', 'Primary Fire'],
  [204, 'Oxide', 'Rook', 'Earthshatter'], [205.2, 'Cole', 'Bell', 'Primary Fire'], [207, 'Fenn', 'Mira', 'Primary Fire'], [212, 'Sable', 'Vesper', 'Primary Fire'],
  [246, 'Sable', 'Thorn', 'Pulse Bomb'], [249, 'Rook', 'Fenn', 'Primary Fire'], [252, 'Quill', 'Oxide', 'Primary Fire'],
  [303, 'Cole', 'Sable', 'Primary Fire'], [306, 'Oxide', 'Mira', 'Primary Fire'], [309, 'Sable', 'Vesper', 'Primary Fire'], [312, 'Fenn', 'Bell', 'Primary Fire'],
  [356, 'Sable', 'Vesper', 'Primary Fire'], [360, 'Quill', 'Fenn', 'Secondary Fire'], [363, 'Rook', 'Thorn', 'Primal Rage'],
  [411, 'Cole', 'Quill', 'Deadeye'], [411.6, 'Cole', 'Sable', 'Deadeye'], [415, 'Rook', 'Vesper', 'Primary Fire'], [418, 'Oxide', 'Rook', 'Primary Fire'],
  [462, 'Quill', 'Vesper', 'Overclock'], [464, 'Quill', 'Fenn', 'Overclock'], [467, 'Sable', 'Cole', 'Primary Fire'], [470, 'Rook', 'Oxide', 'Primary Fire']
];
export const ULTS = [ // time, player, seconds active
  [99, 'Fenn', 6], [104, 'Bell', 1], [147, 'Vesper', 1], [150, 'Quill', 8], [151, 'Mira', 9], [160, 'Rook', 10],
  [202, 'Thorn', 9], [203.4, 'Oxide', 1], [244.5, 'Sable', 1], [247, 'Fenn', 6], [248.6, 'Bell', 1],
  [305, 'Vesper', 1], [354, 'Rook', 10], [357, 'Mira', 9], [410, 'Cole', 3], [413, 'Fenn', 6], [458, 'Vesper', 1], [460, 'Quill', 8], [461, 'Oxide', 1], [463.2, 'Bell', 1], [466, 'Sable', 1]
];

const wallOf = t => t + (t < ROUND_TWO ? 58.4 : 91.7);
const stampOf = w => { const s = Math.floor(w), p = n => String(n).padStart(2, '0'); return `[${p(Math.floor(s / 3600))}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}]`; };

export function demoLog(ults = ULTS) {
  const rows = [];
  const push = (t, type, ...f) => rows.push({ t, line: `${type},${+t.toFixed(2)},${f.join(',')}` });
  const by = Object.fromEntries(PLAYERS.map(p => [p[0], p]));
  const who = n => [by[n][1], n, by[n][2]];
  push(0, 'match_start', 'Ilios', 'Control', US, THEM);
  push(0, 'round_start', 1, 0, 0, 0, 0);
  for (const p of PLAYERS) push(0, 'hero_spawn', p[1], p[0], p[2], 0, 0);
  const charge = Object.fromEntries(PLAYERS.map(p => [p[0], 0]));
  const up = new Set(), active = {}, down = {};
  // Before someone dies the other team shoots them; the rest of the time the tank soaks up the most.
  const pick = (list, i, t) => list[[0, 0, 0, 1, 1, 2, 2, 3, 4][Math.floor(Math.abs(Math.sin(i * 12.9 + t * 78.2)) * 43758) % 9] % list.length];
  const dying = (list, t) => list.find(p => KILLS.some(k => k[2] === p[0] && k[0] > t - 1 && k[0] - t <= 4));
  const wobble = (i, t) => 1 + .35 * Math.sin(i * 7.3 + t * .61) + .2 * Math.sin(i * 3.1 + t * .23);
  for (let t = 1; t <= 474; t++) {
    const heat = Math.min(...KILLS.map(k => Math.abs(k[0] - 3 - t))) < 9 ? 1.5 : t % 45 > 12 ? .62 : .3;
    PLAYERS.forEach(([name, team, hero, dps, hps, cost], i) => {
      for (const u of ults) if (u[1] === name && u[0] > t - 1 && u[0] <= t) {
        if (!up.has(name)) { globalThis.demoMisses?.push([...u, Math.round(charge[name] / cost * 100)]); continue; }
        push(u[0], 'ultimate_start', team, name, hero, 0, 1); push(u[0] + u[2], 'ultimate_end', team, name, hero, 0, 1);
        up.delete(name); active[name] = u[0] + u[2]; charge[name] = 0;
      }
      for (const k of KILLS) if (k[2] === name && k[0] > t - 1 && k[0] <= t) down[name] = k[0] + 9;
      if (down[name] > t || active[name] > t) return;
      const living = PLAYERS.filter(p => p[0] !== name && !(down[p[0]] > t)), rivals = living.filter(p => p[1] !== team), mates = living.filter(p => p[1] === team);
      const rival = i % 5 < 3 && dying(rivals, t) || pick(rivals, i, t) || PLAYERS.find(p => p[1] !== team);
      const mate = dying(mates, t) || pick(mates, i, t) || PLAYERS.find((p, j) => p[1] === team && j !== i);
      const w = Math.max(.1, wobble(i, t)) * heat, d = dps * w, h = hps * w;
      if (d > 1) push(t, 'damage', team, name, hero, ...who(rival[0]), 'Primary Fire', d.toFixed(2), 0, 0);
      if (h > 1) push(t, 'healing', team, name, hero, ...who(mate[0]), 'Primary Fire', h.toFixed(2), 0);
      if (up.has(name)) return;
      charge[name] += d + h + 5;
      if (charge[name] >= cost) { up.add(name); push(t + .01, 'ultimate_charged', team, name, hero, 0, 1); }
    });
  }
  for (const [t, a, b, ability] of KILLS) push(t, 'kill', ...who(a), ...who(b), ability, 60, 0, 0);
  for (const [t, round, team] of [[55, 1, US], [112, 1, THEM], [165, 1, US], [215, 1, THEM], [257, 1, US], [316, 2, THEM], [370, 2, US], [424, 2, THEM]]) push(t, 'objective_captured', round, team, 0, 0, 0, 0);
  push(ROUND_TWO - .5, 'round_end', 1, US, 1, 0, 0);
  push(ROUND_TWO, 'round_start', 2, 0, 1, 0, 1);
  push(476, 'match_end', 2, 2, 0);
  return rows.map((r, i) => ({ ...r, i })).sort((a, b) => a.t - b.t || a.i - b.i).map(r => `${stampOf(wallOf(r.t))} ,${r.line}`).join('\n') + '\n';
}

const VOICES = { Bell: 'bell.ow', Mira: 'mira_k', Rook: 'rook', Quill: 'quill', Sable: 'sable tooth' };
// match time, who, seconds, what they said
const LINES = [
  [8, 'Rook', 2.4, 'Alright, first fight. Let\'s play high ground left.'],
  [12, 'Rook', 2.6, 'I\'m going off your peek, kill Cass first.'],
  [15.5, 'Sable', 1.2, 'Yep, with you.'],
  [24, 'Quill', 1.6, 'Cass top right.'],
  [36, 'Rook', 1.1, 'Go in three.'],
  [39, 'Rook', .8, 'Ana, Ana.'],
  [42, 'Sable', .9, 'Ana dead.'],
  [43, 'Quill', 1.2, 'Cass one, Cass one.'],
  [46, 'Mira', 1.1, 'Brig half.'],
  [51, 'Bell', 2.2, 'Clean. Touch point.'],
  [58, 'Bell', 3, 'Genji\'s like seventy five, their Ana is sixty.'],
  [70, 'Bell', 1.8, 'Rein shatter\'s ninety.'],
  [77, 'Mira', 1.7, 'My kitsune is eighty.'],
  [80, 'Bell', 2.4, 'They\'ll have blade next fight, blade is ninety.'],
  [84, 'Bell', 2.2, 'My beat is eighty.'],
  [86, 'Bell', 2.6, 'I\'ll save beat for blade, okay?'],
  [89.4, 'Mira', .8, 'Copy.'],
  [93, 'Quill', 2.8, 'Can we just hold main and wait.'],
  [97, 'Sable', 3.4, 'Tracer flank, I\'m going behind them, backline is alone.'],
  [98.8, 'Bell', 1.4, 'Blade, blade!'],
  [103, 'Quill', 1, 'I\'m dead.'],
  [106, 'Rook', 1.4, 'I\'m one, help me.'],
  [110.4, 'Bell', 1.6, 'It\'s lost, reset.'],
  [118, 'Bell', 3.2, 'They used blade. They have nano and shatter.'],
  [124, 'Bell', 1.8, 'Rally is up too, careful.'],
  [128, 'Rook', 3.4, 'Next fight, overclock into kitsune rush, start on Ana.'],
  [132, 'Quill', 1.6, 'Okay, on my call.'],
  [134.5, 'Mira', 1.2, 'Got it, kitsune ready.'],
  [137, 'Rook', 2.6, 'If Quill dies we back out.'],
  [148.6, 'Quill', 1.2, 'Go now, go now.'],
  [150.5, 'Quill', 1, 'Focus Ana.'],
  [153, 'Quill', .8, 'Cass, Cass.'],
  [155.5, 'Rook', 1, 'Genji low.'],
  [164, 'Bell', 2.4, 'Nice. They used nano, no nano.'],
  [172, 'Bell', 2.6, 'Blade is around sixty.'],
  [180, 'Bell', 2.2, 'Genji blade in ten seconds.'],
  [184, 'Mira', 2.2, 'My kitsune is twenty five.'],
  [188, 'Sable', 2, 'I have pulse.'],
  [193, 'Rook', 2.6, 'Just hold choke, no commit.'],
  [203, 'Quill', 2.2, 'Oh my god, how did we not see that.'],
  [208, 'Bell', 1.2, 'Get out, reset.'],
  [216, 'Mira', 2.4, 'They used shatter and rally.'],
  [222, 'Bell', 3.4, 'Genji has blade, high noon is up, they have nano soon.'],
  [228, 'Bell', 2, 'I have beat for blade.'],
  [231, 'Sable', 2.6, 'Pulse on Brig, kill Brig first.'],
  [234.2, 'Bell', 1, 'Yep, copy.'],
  [236.4, 'Sable', 2.2, 'When she turns I go, on my call.'],
  [239, 'Rook', 2.2, 'If it\'s bad we just leave.'],
  [243.4, 'Sable', .9, 'Going in.'],
  [247.4, 'Bell', 1, 'Beat, beat in.'],
  [248, 'Rook', .9, 'Genji one.'],
  [251, 'Quill', 1, 'Rein, Rein.'],
  [266, 'Bell', 3, 'Round two. Nano\'s up, they don\'t have blade.'],
  [272, 'Bell', 2.4, 'High noon\'s up, shatter is seventy.'],
  [277, 'Rook', 2, 'I have primal.'],
  [281, 'Rook', 3, 'They have more ults. Save primal, we just poke this one.'],
  [286, 'Quill', 3.2, 'I want to play right side I think, or main, I don\'t know.'],
  [300.6, 'Rook', 3, 'Back up, back up, wait for me.'],
  [300.9, 'Quill', 2.8, 'Rein is so low, he\'s one, he\'s one, push.'],
  [301.2, 'Sable', 2.6, 'I can get Ana, go on Ana, go go.'],
  [305.4, 'Mira', 1.4, 'Nano, they nanoed Rein.'],
  [313, 'Bell', 1.4, 'Regroup, regroup.'],
  [320, 'Bell', 3.4, 'They used nano. Blade fifty, shatter\'s up, high noon\'s up.'],
  [328, 'Rook', 3.4, 'This one we use primal and kitsune, dive Ana first.'],
  [332, 'Mira', 1.3, 'Okay, kitsune on you.'],
  [335, 'Quill', 1.4, 'Hold overclock.'],
  [338, 'Bell', 2.4, 'Blade is close. My beat\'s ninety.'],
  [342, 'Rook', 2.6, 'When Rein swings I jump. If not we leave.'],
  [353, 'Rook', .9, 'Jumping, go.'],
  [354.6, 'Sable', .8, 'Ana one.'],
  [358.5, 'Quill', 1, 'Genji, Genji.'],
  [370, 'Bell', 3.2, 'Blade\'s up. Their nano is around ninety.'],
  [378, 'Sable', 2.6, 'They used high noon last fight, no high noon.'],
  [386, 'Bell', 2, 'I have beat.'],
  [390, 'Rook', 2.8, 'Quill open main, kill Cass first, on my jump.'],
  [394, 'Quill', 1.1, 'Okay.'],
  [398, 'Quill', 2, 'I have overclock, hold overclock.'],
  [409.2, 'Rook', .8, 'Go go.'],
  [412.4, 'Quill', 1.8, 'He had high noon the whole time.'],
  [419, 'Bell', 1.6, 'Reset, don\'t stagger.'],
  [426, 'Bell', 3.4, 'They used high noon and blade. Shatter\'s up, nano\'s up, rally is up.'],
  [433, 'Bell', 3, 'We have beat, overclock and pulse.'],
  [438, 'Rook', 3.4, 'Last fight. Overclock first, beat for shatter, focus Ana.'],
  [442, 'Quill', 1.3, 'Copy, on my call.'],
  [444, 'Bell', 1.2, 'Got it.'],
  [447, 'Rook', 2.4, 'If they nano Rein we back out and go again.'],
  [459.2, 'Quill', 1, 'Go now.'],
  [461.4, 'Quill', .8, 'Ana, Ana.'],
  [463, 'Bell', .9, 'Beat in.'],
  [465.6, 'Sable', 1, 'Pulse, Cass one.'],
  [468.5, 'Rook', .8, 'Rein, Rein.'],
  [472, 'Bell', 2, 'That\'s the map. Good comms.']
];

export const DEMO_LAG = 37.5; // The fictional recording was started 37.5 seconds before the log.
export const demoSegments = () => LINES.map(([t, who, length, text]) => ({ speaker: VOICES[who], start: wallOf(t) + DEMO_LAG, end: wallOf(t) + DEMO_LAG + length, text }));
