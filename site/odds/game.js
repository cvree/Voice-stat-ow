// The questions for the guessing game. The answer is what really happened, never the model.
import { SEEN } from './model.js';

export const ROUNDS = 8, OFTEN = 1000;
export const read = key => ({ lost: [Number(key[0]), Number(key[1])], edge: Number(key.slice(2)), won: SEEN[key][0], seen: SEEN[key][1] });
// No sure things: a fight one team won 99 times in 100 teaches nothing.
export const POOL = Object.keys(SEEN).map(read).filter(q => q.seen >= OFTEN && q.won / q.seen >= .02 && q.won / q.seen <= .98 && !(q.lost[0] === q.lost[1] && !q.edge));
// What really happened from here, when teams were here often enough. Two or more extra ults are counted together, so those are worked out instead.
export function known({ lost, ups }) {
  const edge = ups[0] - ups[1], key = `${lost[0]}${lost[1]}${edge}`;
  return Math.abs(edge) < 2 && SEEN[key]?.[1] >= OFTEN ? read(key) : null;
}
export const answer = q => Math.round(100 * q.won / q.seen);

export function deal(random = Math.random, n = ROUNDS) {
  const left = POOL.slice(), out = [];
  while (out.length < n && left.length) {
    const [q] = left.splice(Math.floor(random() * left.length), 1);
    // The same fight seen from the other side is the same question.
    if (out.some(o => o.lost[0] === q.lost[1] && o.lost[1] === q.lost[0] && o.edge === -q.edge)) continue;
    out.push(q);
  }
  return out;
}
export const average = misses => misses.length ? Math.round(misses.reduce((a, b) => a + b, 0) / misses.length) : null;
