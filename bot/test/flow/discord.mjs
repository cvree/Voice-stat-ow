// The real discord.js with a client that never leaves this computer.
import { EventEmitter } from 'node:events';
import { Collection } from 'discord.js';
export * from 'discord.js';

export class Client extends EventEmitter {
  constructor() { super(); globalThis.fake.client = this; }
  user = { id: 'bot' };
  application = { id: 'app' };
  guilds = { cache: new Collection([[globalThis.fake.guild.id, globalThis.fake.guild]]) };
  channels = { fetch: async id => globalThis.fake.channels[id] };
  async login() { setImmediate(() => this.emit('clientReady', this)); }
  async destroy() {}
}
