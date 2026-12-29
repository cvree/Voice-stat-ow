// Made-up nights, heart rates and maps, so the page can be tried without a watch. Nothing here is ever saved.
import { addDays, record } from './nights.js';
import { hm } from './summary.js';

export function demo(today) {
  let seed = 7; const roll = () => (seed = seed * 16807 % 2147483647) / 2147483647, wave = () => roll() + roll() + roll() - 1.5;
  const ready = [], comms = [], beats = [];
  for (let back = 69; back >= 0; back--) {
    const id = addDays(today, -back), short = back === 3 || back > 6 && back % 5 === 1;
    const late = Math.round(wave() * (back < 5 ? 14 : 34)) + (short ? 95 : 0), bed = (23 * 60 + 40 + late + 1440) % 1440, minutes = Math.round((short ? 322 : 446) + wave() * 24), woke = (bed + minutes + 22) % 1440;
    ready.push(record(id, 'Made up', {
      sleep: { start: `${bed > 720 ? addDays(id, -1) : id}T${hm(bed)}:00+00:00`, end: `${id}T${hm(woke)}:00+00:00`, minutes },
      resting: Math.round((back ? 57 : 63) + wave() * 1.6 + (short ? 2 : 0)), hrv: Math.round((back ? 54 : 50) * Math.exp(wave() * .13) * (short ? .9 : 1))
    }));
    if (back % 2 === 0 || short) { const n = 7 + Math.floor(roll() * 4); comms.push({ id: `made-up-${id}`, at: `${id}T19:30:00Z`, map: 'Ilios', hero: 'Zenyatta', fights: 6, job: { id: 'answer', title: 'Did you answer?', say: '' }, picked: back > 64, counts: { answer: { n, hit: Math.round(n * ((short ? .42 : .6) + wave() * .12)) } }, times: {}, lines: {}, setups: [] }); }
  }
  const fights = [[70, 112], [168, 205], [262, 318], [390, 428], [500, 562]], start = Date.parse(`${today}T19:30:00Z`), points = [];
  let bpm = 84;
  for (let s = 0; s <= 620; s += 5) { const f = fights.findIndex(([a, b]) => s >= a && s <= b), aim = f < 0 ? 84 : [108, 113, 121, 90, 126][f]; bpm += (aim - bpm) * .22; points.push([start / 1000 + s, Math.round(bpm + wave() * 2)]); }
  beats.push({ id: today, source: 'Made up', points });
  if (comms.at(-1).id !== `made-up-${today}`) comms.push({ ...comms.at(-1), id: `made-up-${today}`, at: `${today}T19:30:00Z` });
  Object.assign(comms.at(-1), { clock: { start: `${today}T19:30:00Z`, end: `${today}T19:40:20Z`, fights } });
  return { ready, comms, beats, habit: { type: 'bedtime', target: 23 * 60 + 45, since: addDays(today, -4) } };
}
