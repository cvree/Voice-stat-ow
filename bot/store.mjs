// Each session is a folder: session.json, one .ogg per player, and comms.json once it is transcribed.
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

const ID = /^\d{8}-\d{6}$/;
const read = path => { try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return null; } };
function save(path, value) {
  writeFileSync(`${path}.part`, JSON.stringify(value, null, 1));
  renameSync(`${path}.part`, path);
}

export class Store {
  constructor(folder, logFolder = null) {
    this.folder = folder;
    this.sessions = join(folder, 'sessions');
    this.logFolder = logFolder;
    mkdirSync(this.sessions, { recursive: true });
    const keyFile = join(folder, 'key.txt');
    if (!existsSync(keyFile)) writeFileSync(keyFile, randomBytes(18).toString('base64url'), { mode: 0o600 });
    this.key = readFileSync(keyFile, 'utf8').trim();
  }
  path(id, ...rest) {
    if (!ID.test(id)) throw new Error('Not a session');
    return join(this.sessions, id, ...rest);
  }
  create(channel, at = new Date()) {
    const id = at.toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-');
    mkdirSync(this.path(id));
    const session = { id, channel, state: 'recording', startedAt: at.toISOString(), endedAt: null, tracks: [] };
    this.save(session);
    return session;
  }
  save(session) { save(this.path(session.id, 'session.json'), session); }
  get(id) { return ID.test(id) ? read(this.path(id, 'session.json')) : null; }
  list() { return readdirSync(this.sessions).filter(f => ID.test(f)).sort().reverse().map(id => this.get(id)).filter(Boolean); }
  transcript(id) { return read(this.path(id, 'comms.json')); }
  saveTranscript(id, comms) { save(this.path(id, 'comms.json'), comms); }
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
  log(session, name) { return this.logs(session).find(p => basename(p) === name) || null; }

  dropTrack(session, userId) {
    session.tracks = session.tracks.filter(t => t.userId !== userId);
    this.save(session);
    this.sweep(session);
  }
  // Deletes recordings that no longer belong to anyone. Windows refuses while the transcriber has one open, so this runs again after it.
  sweep(session) {
    const keep = new Set(session.tracks.map(t => t.file));
    for (const file of readdirSync(this.path(session.id))) if (file.endsWith('.ogg') && !keep.has(file)) {
      try { rmSync(this.path(session.id, file), { force: true }); } catch (e) { console.error(`Will delete ${file} later: ${e.code}`); }
    }
  }
  // Takes one person's voice and lines out of every finished session, and forgets their name.
  forget(userId) {
    let count = 0;
    for (const session of this.list()) {
      const mine = session.tracks.filter(t => t.userId === userId).map(t => t.name);
      if (!mine.length) continue;
      const comms = this.transcript(session.id);
      if (comms) save(this.path(session.id, 'comms.json'), { ...comms, speakers: comms.speakers.filter(s => !mine.includes(s.name)) });
      this.dropTrack(session, userId);
      count++;
    }
    const names = this.names();
    delete names[userId];
    save(join(this.folder, 'names.json'), names);
    return count;
  }
  cleanAudio(days, now = Date.now()) {
    for (const session of this.list()) {
      if (session.state !== 'ready' || now - Date.parse(session.startedAt) < days * 864e5) continue;
      for (const t of session.tracks) rmSync(this.path(session.id, t.file), { force: true });
    }
  }
}
