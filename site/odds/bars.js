// A team's numbers beside real scrims: where each one sits, whether it matters, and the one to work on first.
import { NUMBERS, place } from './odds.js';
import { BARS, FROM } from './model.js';

export const ENOUGH = 5;
// What goes with winning on the other maps of the same scrim, strongest first, and what does not. Winning here is winning fights.
export const MATTERS = Object.keys(NUMBERS).filter(id => Math.abs(BARS[id].wins) >= .15).sort((a, b) => Math.abs(BARS[b].wins) - Math.abs(BARS[a].wins));
export const DOESNT = Object.keys(NUMBERS).filter(id => !MATTERS.includes(id));
const DO = {
  first: 'Pick the first target before the fight. Everyone shoots it on the go.',
  convert: 'When the first kill lands, say "go" and all push together.',
  comeback: 'Lost one? Trade right away, or leave before the second.',
  trade: 'Stay close enough to shoot whoever kills your teammate.',
  cash: 'Name the target before you press the ult.',
  extra: 'Two down? Say "reset". Everyone leaves together.'
};

export const show = (id, v) => NUMBERS[id].unit === '%' ? `${Math.round(100 * v)}%` : (Math.round(10 * v) / 10).toFixed(1);
/** totals: { id: [sum, chances] }. One map is compared with single maps, three or more with whole scrims. */
export function rows(totals, maps) {
  const set = maps >= 3 ? 'night' : 'one';
  return [...MATTERS, ...DOESNT].map(id => {
    const [sum = 0, n = 0] = totals[id] || [], ladder = BARS[id][set], v = n ? sum / n : null;
    return { id, ...NUMBERS[id], sum, n, value: v, middle: ladder[20], ladder, matters: MATTERS.includes(id), place: n >= ENOUGH ? place(v, ladder, NUMBERS[id].good) : null };
  });
}
// The lowest place among those that matter. The goal is the middle team, or the top quarter for a team already past it.
export function first(list) {
  const low = list.filter(r => r.matters && r.place !== null).sort((a, b) => a.place - b.place)[0];
  if (!low) return null;
  const top = NUMBERS[low.id].good === 'less' ? low.ladder[10] : low.ladder[30], better = v => low.good === 'less' ? v < low.value : v > low.value;
  const goal = better(low.middle) && show(low.id, low.middle) !== show(low.id, low.value) ? low.middle : better(top) ? top : null;
  return { ...low, goal, todo: DO[low.id] };
}
const word = p => p >= 80 ? 'great' : p >= 60 ? 'good' : p >= 40 ? 'mid' : p >= 20 ? 'low' : 'poor';
const row = r => `<li class="${r.place === null ? 'few' : word(r.place)}"><h3>${r.title}</h3><b>${r.value === null ? '–' : show(r.id, r.value)}</b>
  <div class="rail" ${r.place === null ? 'aria-hidden="true"' : `role="img" aria-label="${r.place === 50 ? 'In the middle of' : `Ahead of ${r.place} in 100`} real teams"`} style="--at:${r.place ?? 50}"><i></i>${r.place === null ? '' : `<em>${r.place}</em>`}</div>
  <small>${r.says} ${r.place === null ? `Only ${r.n} so far, too few to compare.` : `Middle team: ${show(r.id, r.middle)}.`}</small></li>`;
export function barsView(list) {
  return `<ul class="rails">${list.filter(r => r.matters).map(row).join('')}</ul>
  <details class="more"><summary>These don't go with winning</summary><p class="hint">Teams that did better at these did not win more.</p><ul class="rails">${list.filter(r => !r.matters).map(row).join('')}</ul></details>`;
}
export const source = `${FROM.fights.toLocaleString('en-US')} real fights`;
