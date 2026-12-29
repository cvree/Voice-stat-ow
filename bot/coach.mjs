// Runs the coach on one map at a time and keeps what it said. No Discord in here, so all of it can be tested.
import { readFileSync, statSync } from 'node:fs';
import { basename } from 'node:path';
import { coach } from '../site/coach/coach.js';
import { buildCharge } from '../site/room/charge.js';
import { findOffset } from '../site/room/grade.js';
import { matchRoster } from '../site/room/import.js';
import { parseLog } from '../site/room/log.js';
import { buildWords } from '../site/room/words.js';
import { jobsOf, keepCounts } from './player.mjs';
import { lastMap } from './session.mjs';

const REMEMBER = 10; // Maps the coach looks back over.
const CLOCK = { strength: 1.2, near: 30 }; // Less is enough when the file's own time says the same.
const SURE = 2; // How much better the best timing has to be than the next one. Fight Room uses the same number.
const IN_TIME = 4 * 60 * 1000; // After this the next map may have started, so the coach waits to be asked.

export const linesOf = comms => (comms?.speakers || []).flatMap(s => s.segments.map(x => ({ speaker: s.name, start: x.start, end: x.end, text: x.text })));

// ended: when the file was last written, in seconds of the recording.
// The game log of this map, lined up with the voice. Null when there is none, or when it is not clearly the same map.
export function gameFor({ files, segments, from, to }) {
  let best = null;
  const last = segments.reduce((most, s) => Math.max(most, s.end), 0), speakers = [...new Set(segments.map(s => s.speaker))];
  if (!speakers.length) return null;
  for (const { name, text, ended = null } of files) {
    try {
      const log = parseLog(text, name), words = buildWords(log.players.flatMap(p => p.heroes.map(h => h.hero)));
      const { offset, strength } = findOffset({ log, segments, words, range: [-last - 30, log.end + 30] });
      const overlap = Math.min(to ?? Infinity, log.end - offset) - Math.max(from, -offset);
      const agrees = ended !== null && Math.abs(log.end - ended - offset) <= CLOCK.near;
      if (strength < (agrees ? CLOCK.strength : SURE) || overlap < Math.min(60, log.end / 2) || best && best.strength >= strength) continue;
      const roster = matchRoster(speakers, log), voices = team => speakers.filter(s => log.players.find(p => p.name === roster[s])?.team === team).length;
      const [a, b] = log.teams;
      // With nobody's name in the log there is no telling which team is ours.
      if (voices(a) === voices(b)) continue;
      best = { strength, game: { log, charge: buildCharge(log), roster, team: voices(b) > voices(a) ? b : a, offset } };
    } catch { /* Not a ScrimTime log, or one the game has only just begun. */ }
  }
  return best?.game || null;
}

const logFiles = (store, session) => store.logs(session).flatMap(p => { try { return [{ name: basename(p), text: readFileSync(p, 'utf8'), ended: (statSync(p).mtimeMs - Date.parse(session.startedAt)) / 1000 }]; } catch { return []; } });

// Names change and two players can swap "Rook" and "Rook 2", so an earlier debrief is read with today's names, by who they are in Discord.
function sameNames(report, then, now) {
  if (!Array.isArray(report.players)) return report;
  return { ...report, players: report.players.map(p => {
    const user = then?.tracks.find(t => t.name === p.voice)?.userId;
    // Someone who is not here now keeps a name that nobody here can have.
    return { ...p, voice: user === undefined ? `\n${p.voice}` : now.tracks.find(t => t.userId === user)?.name ?? `\n${user}` };
  }) };
}

// Earlier debriefs of the same team, oldest first. One Discord server is one team.
export function pastFor(store, session, n) {
  const before = store.list().filter(s => s.guildId && s.guildId === session.guildId && s.id <= session.id).reverse()
    .flatMap(s => (s.maps || []).filter(m => s.id < session.id || m.n < n).map(m => ({ id: s.id, n: m.n })));
  const found = [];
  while (before.length && found.length < REMEMBER) { const m = before.pop(), report = store.report(m.id, m.n); if (report) found.unshift(sameNames(report, store.get(m.id), session)); }
  return found;
}

// Coaches one map from what is written down of it. Returns null when there is nothing worth saying.
export function coachMap(store, session, n) {
  const map = session.maps.find(m => m.n === n), segments = linesOf(store.map(session.id, n));
  store.dropReport(session.id, n);
  if (!map) return null;
  if (!segments.length) { keepCounts(store, session, n); return null; }
  const input = { segments, span: { from: map.from, to: map.to ?? Infinity }, game: gameFor({ files: logFiles(store, session), segments, from: map.from, to: map.to }), full: map.full === true };
  const report = coach({ ...input, past: pastFor(store, session, n), jobs: jobsOf(store, session, n) });
  // Talk after the last map is not a map.
  if (map.to === null && n > 1 && report.fights.length < 2) { keepCounts(store, session, n); return null; }
  store.saveReport(session.id, n, report);
  keepCounts(store, session, n, input, report);
  return report;
}

// Someone took their voice back. Every debrief they were in is made again without them, oldest first, because later ones look back at earlier ones.
export function coachAgain(store, sessions) {
  const again = [];
  for (const session of [...sessions].sort((a, b) => a.id < b.id ? -1 : 1)) for (const { n } of session.maps || []) {
    if (!store.map(session.id, n)) continue;
    let report = null;
    try { report = coachMap(store, session, n); } catch (e) { console.error(`Could not coach map ${n} again: ${e.message}`); }
    again.push({ session, n, report });
  }
  return again;
}

// Writes down one stretch of the recording. Someone may take their voice back while this runs, so their lines are dropped before anything is saved.
export async function writeMap({ store, id, n, transcribe }) {
  const before = store.get(id), map = before.maps.find(m => m.n === n);
  try { await transcribe({ folder: store.path(id), out: `map-${n}.json`, from: map.from, to: map.to }); }
  finally { const now = store.get(id); if (now) store.sweep(now); }
  const now = store.get(id), said = store.map(id, n);
  if (!now) return null;
  const file = (session, name) => session.tracks.find(t => t.name === name)?.file;
  said.speakers = said.speakers.filter(s => file(now, s.name) && file(now, s.name) === file(before, s.name));
  store.saveMap(id, n, said);
  return now;
}

export const unwritten = (store, session) => { lastMap(session); return session.maps.filter(m => !store.map(session.id, m.n)); };

// All maps as one transcript, the way Fight Room wants it.
export function joinMaps(store, session) {
  const maps = session.maps.map(m => store.map(session.id, m.n)).filter(Boolean);
  const speakers = session.tracks.map(t => ({ name: t.name, segments: maps.flatMap(m => m.speakers.find(s => s.name === t.name)?.segments || []) }));
  return { format: 'voice-stat-comms', version: 1, startedAt: session.startedAt, model: maps.at(-1)?.model || '', speakers };
}

// The coach only speaks by itself in the break it was asked about.
export function maySpeak({ on, pressed, now, session, n, newGame = false }) {
  return on && !newGame && now - pressed <= IN_TIME && session.maps.at(-1)?.n === n;
}

/* ---------- The debrief as a Discord message ---------- */
const cut = (text, most) => text.length > most ? `${text.slice(0, most - 1).trimEnd()}…` : text;
const fights = n => `${n} fight${n === 1 ? '' : 's'}`;

export function debriefText(report, { n = 1, plain = s => s } = {}) {
  const say = (text, most = 100) => plain(cut(text, most)), quote = q => `${say(q.who, 24)}: “${say(q.text)}”`;
  const title = `**Map ${n}${report.map ? `, ${say(report.map, 30)}` : ''}**`;
  if (!report.fights.length) return `${title}\nI could not hear any fights, so there is no debrief for this one.`;
  const score = report.source === 'log' ? `${fights(report.fights.length)}, ${report.won} won` : `I heard ${fights(report.fights.length)}${report.won ? `. It sounded like you won ${report.won}` : ''}`;
  const lines = [`${title}\n${score}.`];
  if (report.best?.quote) lines.push(`**Copy this**, fight ${report.best.fight}. ${quote(report.best.quote)}`);
  if (report.fix) lines.push(`**Fix this**, fight ${report.fix.fight}. ${say(report.fix.text, 160)}${report.fix.say ? `\nSay this: “${say(report.fix.say)}”` : ''}${report.fix.ask ? `\nTalk about it: ${say(report.fix.ask, 120)}` : ''}`);
  const jobs = [];
  for (const p of report.players.slice(0, 7)) {
    const name = `**${say(p.who, 24)}**`;
    // Seven of ten can be one good evening, so this only says that the next job starts. The verdict is in /scrim me.
    if (p.finished) jobs.push(`${name} ${say(p.finished.title, 50)}, ${p.finished.hits} of ${p.finished.n}. Time for the next job`);
    if (p.job) jobs.push(`${name} ${say(p.job.title, 50)}, ${p.job.hits} of ${p.job.n}`);
  }
  if (report.team?.job) jobs.push(`**Everyone** ${say(report.team.job.title, 60)}, ${report.team.job.hits} of ${report.team.job.n}`);
  if (jobs.length) lines.push(`**Your jobs for the next map**\n${jobs.join('\n')}`);
  lines.push('-# The full debrief is on the computer running the bot.');
  return cut(lines.join('\n\n'), 1190);
}
