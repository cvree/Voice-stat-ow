// The real voice library with a connection and a player that only write down what happens.
import { EventEmitter } from 'node:events';
export * from '@discordjs/voice';

const note = text => globalThis.fake.did.push(text);
export function joinVoiceChannel({ channelId, selfDeaf, selfMute }) {
  const c = new EventEmitter();
  note(`join${selfMute ? ' muted' : ''}`);
  Object.assign(c, { state: { status: 'ready' }, joinConfig: { channelId, selfDeaf, selfMute }, receiver: globalThis.fake.receiver,
    rejoin: to => { Object.assign(c.joinConfig, to); note(to.selfMute ? 'mute' : 'unmute'); }, subscribe: () => ({ unsubscribe() {} }),
    destroy: () => { c.state = { status: 'destroyed' }; note('leave'); c.emit('destroyed'); } });
  return c;
}
export const entersState = async c => c;
export const createAudioResource = (stream, { inputType }) => { stream.destroy(); return inputType; };
export function createAudioPlayer() {
  const p = new EventEmitter();
  p.play = type => { note(`play ${type}`); p.timer = setTimeout(() => p.emit('idle'), globalThis.fake.length); };
  p.stop = () => { clearTimeout(p.timer); p.emit('idle'); };
  return p;
}
