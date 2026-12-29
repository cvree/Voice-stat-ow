// Each session is a folder: session.json, one .ogg per player, and comms.json once it is transcribed.
// A map has its own map-N.json (what was said) and coach-N.json (the debrief), with coach-N.ogg if it was spoken.
// counts-N.json holds each player's own counts by Discord id. The server never hands it out: only /scrim me does, to that player.
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

const ID = /^\d{8}-\d{6}$/;
const read = path => { try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return null; } };
function save(path, value) {
  writeFileSync(`${path}.part`, JSON.stringify(value, null, 1));
  renameSync(`${path}.part`, path);
}

// Windows refuses to delete a file that is open. The next sweep gets it.
function erase(path) {
  try { rmSync(path, { force: true }); return true; } catch (e) { console.error(`Will delete ${basename(path)} later: ${e.code}`); return false; }
}

export class Store {
  constructor(folder, logFolder = null) {
    this.folder = folder;
    this.sessions = join(folder, 'sessions');
    this.logFolder = logFolder;
    this.speaking = new Set(); // Debriefs being made into sound right now, as "session:map".
    mkdirSync(this.sessions, { recursive: true });
    const keyFile = join(folder, 'key.txt');
    if (!existsSync(keyFile)) writeFileSync(keyFile, randomBytes(18).toString('base64url'), { mode: 0o600 });
    this.key = readFileSync(keyFile, 'utf8').trim();
  }
  path(id, ...rest) {
    if (!ID.test(id)) throw new Error('Not a session');
    return join(this.sessions, id, ...rest);
  }
  create(channel, at = new Date(), guildId = null) {
    const id = at.toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-');
    mkdirSync(this.path(id));
    const session = { id, guildId, channel, state: 'recording', startedAt: at.toISOString(), endedAt: null, tracks: [], maps: [] };
    this.save(session);
    return session;
  }
  save(session) { save(this.path(session.id, 'session.json'), session); }
  get(id) { return ID.test(id) ? read(this.path(id, 'session.json')) : null; }
  list() { return readdirSync(this.sessions).filter(f => ID.test(f)).sort().reverse().map(id => this.get(id)).filter(Boolean); }
  transcript(id) { return read(this.path(id, 'comms.json')); }
  saveTranscript(id, comms) { save(this.path(id, 'comms.json'), comms); }
  map(id, n) { return read(this.path(id, `map-${n}.json`)); }
  saveMap(id, n, comms) { save(this.path(id, `map-${n}.json`), comms); }
  report(id, n) { return read(this.path(id, `coach-${n}.json`)); }
  saveReport(id, n, report) { save(this.path(id, `coach-${n}.json`), report); }
  counts(id, n) { return read(this.path(id, `counts-${n}.json`)); }
  saveCounts(id, n, counts) { save(this.path(id, `counts-${n}.json`), counts); }
  // Takes one player's counts out of a map, and their words out of everyone else's. What the others did still counts.
  dropCounts(id, n, userId, names) {
    const all = this.counts(id, n);
    if (!all) return;
    delete all.users[userId];
    const scrub = l => { if (names.includes(l.by)) l.text = l.by = null; if (l.to && names.includes(l.to.by)) delete l.to; };
    for (const m of Object.values(all.users)) for (const l of Object.values(m.lines).flat()) scrub(l);
    this.saveCounts(id, n, { ...all, left: true });
  }
  // The debrief as sound, or null if it was not made or has been deleted.
  spoken(id, n) { const path = this.path(id, `coach-${n}.ogg`); return existsSync(path) ? path : null; }
  dropSpoken(id, n) { for (const end of ['ogg', 'times.json', 'part.ogg']) erase(this.path(id, `coach-${n}.${end}`)); }
  dropReport(id, n) { rmSync(this.path(id, `coach-${n}.json`), { force: true }); this.dropSpoken(id, n); }

  // The Discord message each debrief was posted in, so it can be changed if someone takes their voice back.
  posts(id) { return read(this.path(id, 'posts.json')) || {}; }
  // waiting: its button still says that the voice is being made.
  setPost(id, n, message, waiting = false) { if (this.get(id)) save(this.path(id, 'posts.json'), { ...this.posts(id), [n]: { id: message, waiting } }); }

  // One switch per server: does the coach speak by itself after a map.
  speaks(guildId) { return Boolean((read(join(this.folder, 'voice.json')) || {})[guildId]); }
  setSpeaks(guildId, on) { save(join(this.folder, 'voice.json'), { ...read(join(this.folder, 'voice.json')), [guildId]: on }); }
  lastWrite(session) {
    const times = session.tracks.map(t => this.path(session.id, t.file)).filter(existsSync).map(p => statSync(p).mtimeMs);
    return Math.max(Date.parse(session.startedAt), ...times);
  }
  remove(id) { rmSync(this.path(id), { recursive: true, force: true }); }

  names() { return read(join(this.folder, 'names.json')) || {}; }
  setName(userId, name) { save(join(this.folder, 'names.json'), { ...this.names(), [userId]: name }); }

  // Game logs written while the session ran. The game may still be writing the last one when recording stops.
  logs(session) {
    if (!this.logFolder || !existsSync(this.logFolder)) return [];
    const from = Date.parse(session.startedAt), to = session.endedAt ? Date.parse(session.endedAt) : Date.now();
    return readdirSync(this.logFolder).filter(f => f.toLowerCase().endsWith('.txt')).map(f => join(this.logFolder, f)).filter(path => {
      const { mtimeMs, birthtimeMs } = statSync(path);
      // File times can be a little behind the clock, so allow a second either way.
      return mtimeMs >= from - 1000 && Math.min(birthtimeMs || mtimeMs, mtimeMs) <= to + 1000;
    });
  }
  // A log that appeared after this moment means that a new game has started, also when the recording is over.
  newLog(since) {
    if (!this.logFolder || !existsSync(this.logFolder)) return false;
    return readdirSync(this.logFolder).filter(f => f.toLowerCase().endsWith('.txt')).some(f => {
      try { const { birthtimeMs, mtimeMs } = statSync(join(this.logFolder, f)); return (birthtimeMs || mtimeMs) > since; } catch { return false; }
    });
  }
  log(session, name) { return this.logs(session).find(p => basename(p) === name) || null; }

  // Takes a player out of one scrim: their voice, their lines, and every debrief that could quote or name them.
  dropTrack(session, userId) {
    const mine = session.tracks.filter(t => t.userId === userId).map(t => t.name);
    const without = comms => ({ ...comms, speakers: comms.speakers.filter(s => !mine.includes(s.name)) });
    if (mine.length) {
      for (const { n } of session.maps || []) {
        const said = this.map(session.id, n);
        if (said) this.saveMap(session.id, n, without(said));
        this.dropReport(session.id, n);
        this.dropCounts(session.id, n, userId, mine);
      }
      const comms = this.transcript(session.id);
      if (comms) this.saveTranscript(session.id, without(comms));
    }
    // Their answers are gone, so from now on nobody can say that no one answered.
    if (mine.length) for (const m of session.maps || []) m.full = false;
    session.tracks = session.tracks.filter(t => t.userId !== userId);
    this.save(session);
    this.sweep(session);
  }
  // Deletes sound that no longer belongs to anyone. Windows refuses while a tool has a file open, so this runs again after each of them.
  sweep(session) {
    const folder = this.path(session.id), keep = new Set(session.tracks.map(t => t.file));
    if (!existsSync(folder)) return;
    for (const file of readdirSync(folder)) {
      const [, n, end] = /^coach-(\d+)\.(ogg|times\.json|part\..+)$/.exec(file) || [];
      const stray = n ? !this.speaking.has(`${session.id}:${n}`) && (end.startsWith('part') || !this.report(session.id, n)) : /^\d+\.ogg$/.test(file) && !keep.has(file);
      if (stray) erase(join(folder, file));
    }
  }
  // Takes one person's voice and lines out of every finished session, and forgets their name. Returns those sessions.
  forget(userId) {
    const changed = [];
    for (const session of this.list()) {
      if (!session.tracks.some(t => t.userId === userId)) continue;
      this.dropTrack(session, userId);
      changed.push(session);
    }
    const names = this.names();
    delete names[userId];
    save(join(this.folder, 'names.json'), names);
    return changed;
  }
  cleanAudio(days, now = Date.now()) {
    for (const session of this.list()) {
      this.sweep(session);
      if (session.state !== 'ready' || now - Date.parse(session.startedAt) < days * 864e5) continue;
      for (const t of session.tracks) erase(this.path(session.id, t.file));
      for (const { n } of session.maps || []) this.dropSpoken(session.id, n);
    }
  }
}
