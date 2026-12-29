// One file per player. Second 10 of every file is second 10 of the session, so the tracks line up.
import { OggOpus, RATE, SILENCE, samplesIn } from './ogg.mjs';

const GAP = 0.2; // Later than this and the player really had stopped talking. Less is network jitter.
const WORTH_RETRYING = 250;
const SAME_TALKING = 0.6; // A shorter gap is drawn as one piece of talking on the Live page.

export class Track {
  constructor(path, clock) {
    this.clock = clock;
    this.ogg = new OggOpus(path);
    this.packets = 0;
    this.lost = 0;
    this.voice = []; // [from, to] in seconds, for showing who has been heard.
  }
  push(packet) {
    if (packet.equals(SILENCE)) return;
    // Discord's encrypted frames end in FA FA. One that arrives still locked would play as noise.
    const locked = packet.length > 2 && packet[packet.length - 1] === 0xfa && packet[packet.length - 2] === 0xfa;
    const length = samplesIn(packet);
    if (locked || !length) { this.lost++; return; }
    const starts = Math.round(this.clock() * RATE) - length;
    if (starts - this.ogg.samples > GAP * RATE) this.ogg.silenceUntil(starts);
    this.ogg.write(packet);
    this.packets++;
    const second = samples => Math.round(100 * samples / RATE) / 100, from = second(this.ogg.samples - length), last = this.voice.at(-1);
    if (!last || from - last[1] > SAME_TALKING) this.voice.push([from, second(this.ogg.samples)]); else last[1] = second(this.ogg.samples);
  }
  // Puts everything heard so far in the file, so a map can be read while the next one is recorded.
  flush() { this.ogg.flush(); }
  close() { this.ogg.close(); }
}

// Keeps listening to one player until stop() is called, even if the voice library drops the stream.
export function listen(receiver, userId, track, manual) {
  let stream = null, stopped = false, timer = null;
  const open = () => {
    if (stopped) return;
    stream = receiver.subscribe(userId, { end: { behavior: manual } });
    stream.on('data', packet => { if (!stopped) track.push(packet); });
    stream.on('error', () => { track.lost++; });
    stream.once('close', () => { if (!stopped) timer = setTimeout(open, WORTH_RETRYING); });
  };
  open();
  return () => { stopped = true; clearTimeout(timer); stream?.destroy(); };
}
