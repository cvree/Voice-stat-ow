// One recording. Knows who agreed, and never opens a file for anyone else.
import { rmSync } from 'node:fs';
import { Track, listen } from './recorder.mjs';

export class Recording {
  constructor({ store, channel, receiver, manual, now = () => performance.now() / 1000 }) {
    this.store = store; this.receiver = receiver; this.manual = manual;
    this.session = store.create(channel);
    const zero = now();
    this.clock = () => now() - zero;
    this.live = new Map();
    this.said = new Map();
  }
  agree(userId, name) {
    this.said.set(userId, true);
    if (this.live.has(userId)) return;
    const taken = new Set(this.session.tracks.map(t => t.name));
    let unique = name;
    for (let n = 2; taken.has(unique); n++) unique = `${name} ${n}`;
    const entry = { file: `${this.session.tracks.reduce((n, t) => Math.max(n, parseInt(t.file, 10)), 0) + 1}.ogg`, name: unique, userId };
    const track = new Track(this.store.path(this.session.id, entry.file), this.clock);
    this.session.tracks.push(entry);
    this.store.save(this.session);
    this.live.set(userId, { track, stop: listen(this.receiver, userId, track, this.manual) });
  }
  // Saying no, or changing your mind, removes what was recorded of you.
  decline(userId) {
    this.said.set(userId, false);
    const mine = this.live.get(userId);
    if (!mine) return;
    mine.stop(); mine.track.close();
    this.live.delete(userId);
    this.store.dropTrack(this.session, userId);
  }
  answered(userId) { return this.said.has(userId); }
  // What has been heard so far, for the Live page.
  heard() { return this.session.tracks.map(t => ({ name: t.name, track: this.live.get(t.userId).track })); }
  names() { return this.session.tracks.map(t => t.name); }
  finish() {
    if (this.session.state !== 'recording') return this.session;
    for (const [userId, { track, stop }] of this.live) {
      stop(); track.close();
      const entry = this.session.tracks.find(t => t.userId === userId);
      Object.assign(entry, { packets: track.packets, lost: track.lost });
    }
    this.live.clear();
    // Someone who agreed and never spoke has an empty file.
    for (const t of this.session.tracks.filter(t => !t.packets)) rmSync(this.store.path(this.session.id, t.file), { force: true });
    this.session.tracks = this.session.tracks.filter(t => t.packets);
    Object.assign(this.session, { state: 'recorded', endedAt: new Date().toISOString() });
    this.store.save(this.session);
    return this.session;
  }
}
