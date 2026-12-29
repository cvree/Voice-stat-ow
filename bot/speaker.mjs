// Plays a debrief in a voice channel. The bot is muted before and after, and nothing else in it can make a sound.
import { createReadStream } from 'node:fs';
import { AudioPlayerStatus, StreamType, VoiceConnectionStatus, createAudioPlayer, createAudioResource } from '@discordjs/voice';

const BREATH = 400; // Discord needs a moment to unmute, or the first word is lost.

export class Speaker {
  constructor({ player = createAudioPlayer, resource = path => createAudioResource(createReadStream(path), { inputType: StreamType.OggOpus }), breath = BREATH } = {}) {
    Object.assign(this, { make: player, resource, breath, now: null });
  }
  get busy() { return Boolean(this.now); }
  // Resolves true when it was heard to the end, false when someone stopped it.
  async play(connection, path, name = path) {
    while (this.now) await this.stop();
    const player = this.make(), turn = this.now = { name, player, stopped: false };
    turn.over = this.run(turn, connection, path);
    return turn.over;
  }
  async run(turn, connection, path) {
    const gone = () => connection.state.status === VoiceConnectionStatus.Destroyed;
    const mute = selfMute => { if (!gone()) connection.rejoin({ channelId: connection.joinConfig.channelId, selfDeaf: connection.joinConfig.selfDeaf, selfMute }); };
    let subscription = null, broke = null;
    try {
      const over = new Promise(done => {
        turn.end = done;
        turn.player.on('error', e => { broke = e; done(); });
        turn.player.on(AudioPlayerStatus.Idle, done);
        connection.once?.(VoiceConnectionStatus.Destroyed, done);
      });
      mute(false);
      await new Promise(r => setTimeout(r, this.breath));
      if (turn.stopped || gone()) return false;
      subscription = connection.subscribe(turn.player);
      turn.player.play(this.resource(path));
      await over;
      if (broke) console.error(`Could not play the debrief: ${broke.message}`);
      return !turn.stopped && !broke && !gone();
    } finally {
      turn.player.stop(true);
      subscription?.unsubscribe();
      mute(true);
      if (this.now === turn) this.now = null;
    }
  }
  async stop() {
    const turn = this.now;
    if (!turn) return;
    turn.stopped = true;
    turn.end?.();
    await turn.over;
  }
}
