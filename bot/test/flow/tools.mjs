// Stands in for the Python tools: says the demo scrim again from the start of each map.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { demoSegments } from '../../../site/room/demo.js';
export { queue } from '../../transcribe.mjs?real';

export async function transcribe({ folder, out, from, to }) {
  globalThis.fake.did.push(`write ${out} ${from ? 'later' : 'start'} ${to === null ? 'end' : 'cut'}`);
  await globalThis.fake.during?.();
  const lines = demoSegments(), speakers = [...new Set(lines.map(s => s.speaker))];
  writeFileSync(join(folder, out), JSON.stringify({ model: 'x', speakers: speakers.map(name => ({ name, segments: to === null && from ? [] : lines.filter(s => s.speaker === name).map(({ start, end, text }) => ({ start: from + start, end: from + end, text })) })) }));
}
export async function speak({ folder, n }) {
  globalThis.fake.did.push(`speak ${n}`);
  await globalThis.fake.speaking?.();
  writeFileSync(join(folder, `coach-${n}.ogg`), 'sound');
}
