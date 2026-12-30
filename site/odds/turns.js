// Joins win chance to the comms: what was said around the moments that moved a fight, and how long a lost fight went on.
import { moments, curve, goneAt } from './odds.js';

export const TALK = { before: 5, answer: 6 };

/** One entry for each fight. Times in `at` are the same clock the calls use. */
export function turns(R, log, w) {
  const said = R.calls.filter(c => !c.skipped);
  return moments(log, R.team).map(m => {
    const line = curve(m, w), kills = line.filter(s => s.kind === 'kill'), last = m.list.at(-1)?.at ?? m.fight.end;
    const pick = sign => kills.filter(s => sign * s.swing > 0).sort((a, b) => sign * (b.swing - a.swing))[0] || null;
    const around = s => s && { ...s, lines: said.filter(c => c.end >= s.at - TALK.before && c.start <= s.at), silent: silence(said, s.at) };
    const gone = goneAt(m);
    let out = null;
    if (gone) {
      const after = m.list.filter(s => s.t > gone.t && s.side === 0);
      const call = said.find(c => c.tags.has('reset') && c.start >= m.fight.start && c.start <= last + TALK.answer) || null;
      out = { at: gone.at, t: gone.t, call, after: call ? call.start - gone.at : null, deaths: after.filter(s => s.kind === 'kill').length, ults: after.filter(s => s.kind === 'ult').length, long: last - gone.at };
    }
    return { number: m.number, m, line, won: m.winner === null ? null : m.winner === 0, worst: around(pick(-1)), best: around(pick(1)), gone: out };
  });
}
// Seconds since anyone last spoke, or null when nobody had yet.
function silence(said, at) {
  const c = said.filter(x => x.start <= at).reduce((most, x) => Math.max(most, x.end), -Infinity);
  return c === -Infinity ? null : Math.max(0, at - c);
}
/** The whole map: the kills that cost most, and how lost fights were left. */
export function mapTurns(R, log, w, most = 5) {
  const all = turns(R, log, w), lost = all.filter(x => x.gone);
  return {
    all, costly: all.filter(x => x.worst?.swing <= -.1).sort((a, b) => a.worst.swing - b.worst.swing).slice(0, most),
    gone: { fights: lost.length, called: lost.filter(x => x.gone.call).length, deaths: lost.reduce((n, x) => n + x.gone.deaths, 0), ults: lost.reduce((n, x) => n + x.gone.ults, 0) }
  };
}
