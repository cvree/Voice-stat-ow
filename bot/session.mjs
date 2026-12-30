// One recording. Knows who agreed, and never opens a file for anyone else.
import { rmSync } from 'node:fs';
import { Track, listen } from './recorder.mjs';

const SETTLE = 90; // Seconds.
const SHORTEST = 60; // Seconds. Less than this is someone pressing twice, not a map.

export class Recording {
  constructor({ store, channel, guildId = null, receiver, manual, now = () => performance.now() / 1000 }) {
    this.store = store; this.receiver = receiver; this.manual = manual;
    this.session = store.create(channel, new Date(), guildId);
    const zero = now();
    this.clock = () => now() - zero;
    this.live = new Map();
    this.said = new Map();
    this.everyone = null; // Has everyone on the call been recorded for the whole of this map? Null until someone has looked.
  }
  agree(userId, name) {
    this.said.set(userId, true);
    if (this.live.has(userId)) return;
    const taken = new Set(this.session.tracks.map(t => t.name));
    let unique = name;
    for (let n = 2; taken.has(unique); n++) unique = `${name} ${n}`;
    // Every file number is used once, so a transcript of a voice that was taken back can never pass for the new one.
    this.session.files = (this.session.files || 0) + 1;
    const entry = { file: `${this.session.files}.ogg`, name: unique, userId };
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
  // Who is on the call now. At the start they get a moment to press Agree.
  here(userIds) { if (this.clock() - (this.session.maps.at(-1)?.to || 0) > SETTLE && userIds.length) this.everyone = this.everyone !== false && userIds.every(id => this.live.has(id)); }
  answered(userId) { return this.said.has(userId); }
  // What has been heard so far, for the Live page.
  heard() { return this.session.tracks.map(t => ({ name: t.name, track: this.live.get(t.userId).track })); }
  names() { return this.session.tracks.map(t => t.name); }
  // The map just ended. It gets its own stretch of the recording, and the next one starts here.
  cut() {
    const to = Math.round(this.clock() * 100) / 100, from = this.session.maps.at(-1)?.to || 0;
    if (this.session.state !== 'recording' || to - from < SHORTEST) return null;
    for (const { track } of this.live.values()) track.flush();
    const map = { n: this.session.maps.length + 1, from, to, full: this.everyone === true };
    this.everyone = null;
    this.session.maps.push(map);
    this.store.save(this.session);
    return map;
  }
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
    lastMap(this.session).full ??= this.everyone === true;
    Object.assign(this.session, { state: 'recorded', endedAt: new Date().toISOString() });
    this.store.save(this.session);
    return this.session;
  }
}

// What was said after the last map that was marked. Without any marks this is the whole recording.
export function lastMap(session) {
  session.maps ??= [];
  const last = session.maps.at(-1);
  if (!last || last.to !== null) session.maps.push({ n: session.maps.length + 1, from: last?.to || 0, to: null });
  return session.maps.at(-1);
}
