// Writes Opus packets into an Ogg file without decoding them (RFC 3533 and RFC 7845).
import { closeSync, openSync, writeSync } from 'node:fs';

export const RATE = 48000;
export const SILENCE = Buffer.from([0xf8, 0xff, 0xfe]);
const SILENCE_SAMPLES = 960;

const CRC = Uint32Array.from({ length: 256 }, (_, i) => {
  let r = i << 24;
  for (let k = 0; k < 8; k++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1;
  return r >>> 0;
});
export function crc(buffer) {
  let c = 0;
  for (const byte of buffer) c = ((c << 8) ^ CRC[((c >>> 24) ^ byte) & 0xff]) >>> 0;
  return c;
}

// How long one Opus packet plays for, in 48 kHz samples. The first byte says so. 0 means it is not valid.
export function samplesIn(packet) {
  if (!packet.length) return 0;
  const config = packet[0] >> 3, code = packet[0] & 3;
  const frame = config < 12 ? [480, 960, 1920, 2880][config & 3] : config < 16 ? [480, 960][config & 1] : [120, 240, 480, 960][config & 3];
  const frames = code === 0 ? 1 : code < 3 ? 2 : packet.length > 1 ? packet[1] & 63 : 0;
  const total = frame * frames;
  return total <= 5760 ? total : 0;
}

export class OggOpus {
  constructor(path) {
    this.file = openSync(path, 'w');
    this.serial = Math.floor(Math.random() * 2 ** 32);
    this.sequence = 0;
    this.samples = 0;
    this.clear();
    const head = Buffer.alloc(19);
    head.write('OpusHead'); head[8] = 1; head[9] = 2; head.writeUInt32LE(RATE, 12);
    const vendor = Buffer.from('voice-stat'), tags = Buffer.alloc(16 + vendor.length);
    tags.write('OpusTags'); tags.writeUInt32LE(vendor.length, 8); vendor.copy(tags, 12);
    this.page([head], [19], 2);
    this.page([tags], [tags.length], 0);
  }
  clear() { this.body = []; this.lacing = []; this.since = this.samples; }
  page(body, lacing, flags) {
    const header = Buffer.alloc(27 + lacing.length);
    header.write('OggS'); header[5] = flags;
    header.writeBigUInt64LE(BigInt(this.samples), 6);
    header.writeUInt32LE(this.serial, 14); header.writeUInt32LE(this.sequence++, 18);
    header[26] = lacing.length; header.set(lacing, 27);
    const page = Buffer.concat([header, ...body]);
    page.writeUInt32LE(crc(page), 22);
    writeSync(this.file, page);
  }
  write(packet) {
    const lacing = [];
    for (let left = packet.length; left >= 0; left -= 255) lacing.push(Math.min(left, 255));
    if (this.lacing.length + lacing.length > 255) this.flush();
    this.body.push(packet); this.lacing.push(...lacing);
    this.samples += samplesIn(packet);
    // One page a second, so a crash costs a second of audio at most.
    if (this.samples - this.since >= RATE) this.flush();
  }
  silenceUntil(samples) {
    while (this.samples + SILENCE_SAMPLES <= samples) this.write(SILENCE);
  }
  flush(flags = 0) {
    if (!this.lacing.length && !flags) return;
    this.page(this.body, this.lacing, flags);
    this.clear();
  }
  close() {
    if (this.file === null) return;
    this.flush(4);
    closeSync(this.file);
    this.file = null;
  }
}
