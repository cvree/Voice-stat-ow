// What one player can ask for: their own counts, map by map. Only they ever get them, so nothing here is posted in a channel.
import { MEASURES, jobOf, playerFile, records } from '../site/coach/measures.js';
import { NEED, progress } from '../site/coach/proof.js';

export const PAGE = 'https://cvree.github.io/Voice-stat-ow/player/';
const MOST = 8e6; // Discord takes files up to 10 MB.

// The jobs a map gave out before someone's lines were taken from it, for coach(). They stay: a job without the map it began on can't be proven.
export function jobsOf(store, session, n) {
  const old = store.counts(session.id, n);
  return old?.left ? Object.fromEntries(session.tracks.filter(t => old.users[t.userId]).map(t => { const { job, picked } = old.users[t.userId]; return [t.name, job && { key: jobOf(job.id), picked }]; })) : {};
}

// Keeps one map's counts for everyone in it. The same map coached again replaces them, so nothing is ever counted twice.
export function keepCounts(store, session, n, input, report) {
  const old = store.counts(session.id, n), map = session.maps.find(m => m.n === n), users = {};
  const at = new Date(Date.parse(session.startedAt) + map.from * 1000).toISOString();
  // The last map ends when the recording does.
  const end = map.to !== null ? new Date(Date.parse(session.startedAt) + map.to * 1000).toISOString() : session.endedAt;
  for (const { voice, record } of report?.fights.length ? records(input, { id: `${session.id}-${n}`, at, end, report }) : []) {
    const user = session.tracks.find(t => t.name === voice)?.userId;
    if (user) users[user] = record;
  }
  // Someone's lines are gone since the first time. Without their "copy" a plan would look unanswered, so what was counted first stays, and so does the job.
  if (old?.left) Object.assign(users, old.users);
  if (Object.keys(users).length || old) store.saveCounts(session.id, n, { left: Boolean(old?.left), users });
}

// This player's maps with this team, oldest first. One Discord server is one team.
export const mapsOf = (store, guildId, userId) => store.list().filter(s => guildId && s.guildId === guildId).reverse()
  .flatMap(s => (s.maps || []).map(m => store.counts(s.id, m.n)?.users[userId]).filter(Boolean));

export function fileOf(name, maps) {
  // Written out once per map: this runs beside the recorder, so it must be quick.
  const bytes = maps.map(m => Buffer.byteLength(JSON.stringify(m)) + 1), bare = m => ({ ...m, lines: {} });
  let size = Buffer.byteLength(JSON.stringify(playerFile(name, []))) + bytes.reduce((a, b) => a + b, 0), cut = 0;
  // The counts matter more than the quotes of long ago.
  while (size > MOST && cut < maps.length) { size -= bytes[cut] - Buffer.byteLength(JSON.stringify(bare(maps[cut]))) - 1; cut++; }
  return Buffer.from(JSON.stringify(playerFile(name, maps.map((m, i) => i < cut ? bare(m) : m))));
}

const of = c => `${c.hit} of ${c.n}`, more = (n, what) => `${n} more ${what}${n === 1 ? '' : 's'}`;
// What is still missing. A long evening can bring all the chances and still be only one evening.
function missing(p, counted) {
  const nights = p.needEvenings && more(p.needEvenings, 'evening');
  return !nights ? more(p.need, 'chance') : counted.n >= NEED ? nights : `${more(p.need, 'chance')}, over at least ${nights},`;
}
function standing(p) {
  if (p.phase === 'start') return `${p.before.n ? `**${of(p.before)}** so far.` : 'Nothing counted yet.'} ${missing(p, p.before)} until your starting number is set.`;
  const numbers = `Before: ${of(p.before)}. Now: **${p.now.n ? of(p.now) : 'no chances yet'}**.`;
  const word = { improved: 'Improved.', worse: 'Worse than before.', same: 'No clear change so far.', counting: '' }[p.state];
  const held = { heroes: 'You played mostly other heroes, so it is too early to say.', fewer: 'The share changed, but not how often you do it in a fight.' }[p.why] || '';
  return [word && `**${word}**`, numbers, held, p.need && p.phase === 'coach' ? `${missing(p, p.now)} until the next check.` : ''].filter(Boolean).join(' ');
}

export function meText(maps) {
  if (!maps.length) return 'Nothing here yet. Press Agree in a scrim, and your counts start after the first map.';
  const { job } = maps.at(-1), lines = [];
  if (job && MEASURES[job.id]) lines.push(`**Your objective: ${job.title}**\n${standing(progress(maps, job.id))}\n${MEASURES[job.id].does}${job.say ? `\nSay this: “${job.say}”` : ''}`);
  else lines.push('**No objective right now.** The coach picks one after a map with enough fights.');
  // A verdict often comes after the coach has moved on, so earlier ones are followed up here.
  const titles = new Map(maps.toReversed().filter(m => m.job && m.job.id !== job?.id).map(m => [m.job.id, m.job.title]));
  const earlier = [...titles].flatMap(([id, title]) => {
    const p = progress(maps, id), stuck = { held: ' It stuck.', lost: ' It slipped since.' }[p.stick?.state] || '';
    return p.state === 'improved' ? [`${title}: improved, ${of(p.before)} to ${of(p.now)}.${stuck}`] : p.state === 'worse' ? [`${title}: worse than before, ${of(p.before)} to ${of(p.now)}.`] : [];
  }).slice(0, 3);
  if (earlier.length) lines.push(`**Earlier**\n${earlier.join('\n')}`);
  lines.push(`Your file is attached. Add it on your player page to see the lines behind every count: <${PAGE}>\nOnly you can see this message.`);
  return lines.join('\n\n');
}
