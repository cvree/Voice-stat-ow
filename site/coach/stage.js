// The parts of the Coach page that need no page: what the stage shows for each spoken part, and when each part starts.
export const textOf = part => part.say ?? part.clip?.text ?? '';

/** What is on stage while one part of the script is spoken. */
export function scene(report, about) {
  const player = voice => report.players.find(p => p.voice === voice), five = report.players.map(p => p.hero).filter(Boolean);
  const show = about?.show;
  if (show === 'fight') return { key: `f${about.fight}`, tone: 'gold', kicker: 'Copy this one', title: `Fight ${about.fight}`, heroes: [player(about.voice)?.hero].filter(Boolean) };
  if (show === 'fix') {
    const text = report.fix?.text || '', named = report.players.filter(p => text.split(/[^\p{L}\p{N}._ -]+| and /u).some(w => w.trim() === p.who || w.trim().startsWith(`${p.who} `)));
    const one = named.length ? named : [player(report.fix?.clip?.voice)].filter(Boolean);
    return { key: `x${about.fight}`, tone: 'red', kicker: 'Fix this one', title: `Fight ${about.fight}`, people: one, heroes: (one.length ? one.map(p => p.hero).filter(Boolean) : five).slice(0, 5) };
  }
  if (show === 'player') { const p = player(about.voice); return { key: `p${about.voice}`, tone: 'blue', kicker: p?.who || '', title: p?.job?.title || p?.finished?.title || '', heroes: [p?.hero].filter(Boolean), voice: about.voice }; }
  if (show === 'jobs') return { key: 'jobs', tone: 'blue', kicker: 'Next map', title: 'One job each', heroes: five };
  if (show === 'team') return { key: 'team', tone: 'green', kicker: 'All of you', title: report.team.job?.title || 'Same again', heroes: five };
  return { key: 'start', tone: 'start', kicker: report.map || 'Map over', title: `${report.fights.length} fight${report.fights.length === 1 ? '' : 's'}${report.won && report.source !== 'voice' ? `, ${report.won} won` : ' heard'.repeat(report.source === 'voice')}`, heroes: ['Bastion'] };
}

/** Start and end of every part in seconds, or null when the sound was made from a different script. A part that was left out has no length. */
export function cues(script, times) {
  const list = Array.isArray(times) ? times : times?.parts, words = times?.script;
  if (!Array.isArray(list) || list.length !== script.length || !list.some(Boolean)) return null;
  if (words && words.some((w, i) => w !== textOf(script[i]))) return null;
  let at = 0;
  const out = list.map(t => { const c = t ? { from: Number(t.from), to: Number(t.to) } : { from: at, to: at }; at = c.to; return c; });
  return out.every(t => Number.isFinite(t.from) && t.to >= t.from) ? out : null;
}

/** Without sound, each part stays long enough to read. */
export function paced(script) {
  let at = 0;
  return script.map(p => { const from = at, words = textOf(p).split(' ').length; at += Math.max(1.8, .8 + words * .3); return { from, to: at }; });
}
export const partAt = (list, t) => { let i = 0; while (i < list.length - 1 && t >= list[i + 1].from) i++; return i; };
export const lasts = list => Math.round(list.at(-1)?.to || 0);
