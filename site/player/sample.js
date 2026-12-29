// A made-up player and season. The same every time. Never saved, never mixed with a real player's maps.
// Finch works on three things in 14 maps: one got better and stuck, one did not move, one is just starting.
const HERO = 'KKLKKKLKKLKKLK', MAPS = ['Ilios', 'Busan', "King's Row", 'Rialto', 'Oasis', 'Midtown', 'Nepal', 'Havana', 'Lijiang Tower', 'Numbani', 'Dorado', 'Ilios', 'Eichenwalde', "King's Row"];
// [hits, chances] for each map.
const HAND = {
  when: [[4, 10], [3, 11], [5, 9], [4, 10], [2, 10], [7, 10], [8, 10], [8, 11], [8, 10], [8, 11], [7, 9], [8, 10], [9, 11], [7, 9]],
  if: [[3, 10], [4, 11], [3, 9], [4, 10], [4, 10], [3, 10], [5, 10], [4, 11], [2, 10], [5, 11], [4, 9], [6, 10], [5, 11], [4, 9]],
  answer: [[1, 2], [1, 3], [1, 2], [0, 2], [2, 3], [1, 3], [1, 2], [2, 3], [1, 2], [0, 2], [1, 2], [1, 2], [0, 2], [2, 4]]
};
const JOB = {
  when: { id: 'when', title: 'Say what you wait for', say: 'When Rein swings, we go Ana.' },
  if: { id: 'if', title: 'Say plan B', say: "If Ana isn't there, we back up and go again." },
  answer: { id: 'answer', title: 'Answer when you are named', say: 'Got it, suzu on you.' }
};
const PICKED = { 4: 'when', 8: 'if', 12: 'answer' };
// The rest: [chances per map, share early in the season, share late, a hit, a miss].
const REST = {
  plan: [10, .3, .5, 'When Rein swings, we go Ana, main.', 'Go Ana.'], where: [10, .5, .7, 'Fight main. Kite back to the corner.', 'Go Ana when Rein swings.'],
  lead: [11, .6, .8, 'I use suzu when Rein swings.', 'My rush is close.'], speak: [11, .8, .9, "I'm holding side. Rush soon.", ''], prompt: [2, .4, .5, 'Where do we want this one?', ''],
  warn: [4, .4, .5, 'Going in three, two, one.', 'Going now.'], next: [3, .5, .6, 'Next one we go left.', ''], answered: [9, .6, .7, 'When Rein swings, we go Ana.', 'We go left this time.'],
  repeats: [30, .1, .06, 'Ana is low. Ana is low.', ''], over: [3, .5, .3, 'Wait, wait, my cleanse.', ''], sum: [9, .2, .3, 'They used two. Tank still has it.', ''],
  mixTrack: [40, .3, .3, 'Ana has nano.', ''], mixOrder: [40, .15, .15, 'Use rush on the next one.', ''], mixPlan: [40, .4, .45, 'When Rein swings, we go Ana.', ''],
  happened: [5, .6, .7, 'Go Ana first.', 'Rush on the next one.'], own: [3, .6, .7, 'I have rush.', ''], track: [5, .6, .8, 'Ana has nano.', 'Genji used blade.'],
  first: [10, .2, .1, '', ''], trade: [4, .4, .5, '', ''], held: [4, .5, .4, '', '']
};
const NOTE = { first: ['You fell first', 'Someone else fell first'], trade: ['A teammate got one back', 'Nobody got one back'], held: ['Rush was up', 'Rush was not up'] };
const CALLS = ['Finch, suzu me when I go in.', 'Kiri, rush on the next one.', 'Finch, can you cleanse Orca?', 'Rush when Rein swings.'], MATES = ['Orca', 'Tern', 'Moss'];

function dice(seed) { return () => { seed = seed + 0x6d2b79f5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

export function sampleFile() {
  const roll = dice(76), pick = list => list[Math.floor(roll() * list.length)];
  let job = null;
  const maps = MAPS.map((map, i) => {
    if (PICKED[i]) job = JOB[PICKED[i]];
    const fights = Math.max(HAND.when[i][1], 11), start = f => 40 + f * 62, counts = {}, lines = {};
    const fill = (id, hit, n, yes, no) => {
      if (!n) return;
      // Hits land anywhere in the map, not all at the front.
      const order = Array.from({ length: n }, (_, k) => k).sort(() => roll() - .5), hits = new Set(order.slice(0, hit));
      counts[id] = { n, hit };
      lines[id] = Array.from({ length: n }, (_, k) => {
        const fight = 1 + Math.floor(k * fights / n), t = Math.round((start(fight) - 14 + roll() * 9) * 10) / 10, ok = hits.has(k);
        if (!ok && /^(?:mix|repeats)/.test(id)) return null;
        if (id === 'answer') { const call = { t, text: pick(CALLS), by: pick(MATES) }; return ok ? { hit: true, fight, t: t + 2, text: pick(['Got it.', 'Got it, suzu on you.', 'Yes, on you.']), by: 'Finch', to: call } : { hit: false, fight, ...call }; }
        const text = ok ? yes : no;
        return { hit: ok, fight, t, text: text || null, by: text ? 'Finch' : null, ...(NOTE[id] && { note: NOTE[id][ok ? 0 : 1] }) };
      }).filter(Boolean);
    };
    fill('when', ...HAND.when[i], 'When Rein swings, we go Ana.', 'Go Ana, main.');
    fill('if', ...HAND.if[i], "If Ana isn't there, we back up.", 'When Rein swings, we go Ana.');
    fill('answer', ...HAND.answer[i]);
    for (const [id, [n, early, late, yes, no]] of Object.entries(REST)) {
      const many = Math.max(0, Math.round(n + (roll() - .5) * n * .4)), share = early + (late - early) * i / 13 + (roll() - .5) * .16;
      fill(id, Math.round(many * Math.min(1, Math.max(0, share))), many, yes, no);
    }
    const secs = (n, mid) => Array.from({ length: n }, () => Math.round((mid + (roll() - .5) * mid) * 10) / 10);
    return {
      id: `made-up-${i + 1}`, at: new Date(Date.UTC(2026, 10, 24 + Math.floor(i / 2) * 3, 19 + i % 2, 10)).toISOString(), map, hero: HERO[i] === 'K' ? 'Kiriko' : 'Lúcio', fights, job, picked: Boolean(PICKED[i]),
      counts, times: { answer: secs(HAND.answer[i][0], 2.6), next: secs(2, 18), over: secs(3, .5) }, lines, setups: [{ fight: 1 + i % 5, text: 'When Rein swings, we go Ana.' }]
    };
  });
  return { format: 'voice-stat-player', version: 1, player: 'Finch', made: '2026-12-14T21:00:00.000Z', maps };
}

export const DAY = '2026-12-14';
export const sampleEyes = () => ({ id: 'made-up-eyes', at: '2026-12-14T19:30:00.000Z', minutes: 11, check: { mean: .05, worst: .09, pass: true }, after: null, measures: { hudChecks: { n: 33, hit: 21 }, share: { middle: .71, killfeed: .1, objective: .04, ult: .08, health: .04, abilities: .03 }, away: { longestMs: 900 }, beforeDeath: [] } });
