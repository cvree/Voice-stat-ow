import { execFile, spawn } from 'node:child_process';
import { join } from 'node:path';
import { EndBehaviorType, VoiceConnectionStatus, entersState, joinVoiceChannel } from '@discordjs/voice';
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, Client, Events, GatewayIntentBits, MessageFlags, SlashCommandBuilder } from 'discord.js';
import { config, python, root } from './config.mjs';
import { Progress, keepPosted, recordingText, writingText } from './progress.mjs';
import { homeAddress, livePage, roomLink, serve } from './server.mjs';
import { Recording } from './session.mjs';
import { Store } from './store.mjs';
import { queue, transcribe } from './transcribe.mjs';

const LONGEST = 5 * 60 * 60 * 1000, EMPTY_FOR = 60 * 1000;
const store = new Store(config.data, config.logFolder);
const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates] });
let active = null, starting = false;
const live = new Map(); // Scrims being recorded or written down, by id, for the Live page.

const COMMAND = new SlashCommandBuilder().setName('scrim').setDescription('Record scrim comms for Fight Room')
  .addSubcommand(s => s.setName('start').setDescription('Join your voice channel and ask who wants to be recorded'))
  .addSubcommand(s => s.setName('stop').setDescription('Stop recording and make the transcript'))
  .addSubcommand(s => s.setName('name').setDescription('Set your Overwatch name so Fight Room knows you')
    .addStringOption(o => o.setName('name').setDescription('Your name in the game, without the numbers').setRequired(true).setMaxLength(32)))
  .addSubcommand(s => s.setName('forget').setDescription('Delete your voice and your lines from every saved scrim'));

const buttons = (disabled = false) => new ActionRowBuilder().addComponents(
  new ButtonBuilder().setCustomId('agree').setLabel('Agree').setStyle(ButtonStyle.Success).setDisabled(disabled),
  new ButtonBuilder().setCustomId('decline').setLabel("Don't record me").setStyle(ButtonStyle.Secondary).setDisabled(disabled));
const quiet = { allowedMentions: { parse: [] } };
// Names are other people's text, so they must not turn into Discord formatting.
const plain = s => s.replace(/[\\`*_~|<>@#[\]()]/g, '\\$&');

function notice(recording, over = false) {
  const names = recording.names().map(plain).join(', ');
  if (over) return `Recording stopped. Recorded: ${names || 'nobody'}.`;
  return `**Want your voice in the scrim review?** Only people who press Agree are recorded.\n`
    + `The recording and transcript are kept on the computer running this bot. ${config.postTranscript ? 'The transcript is also posted in this channel. ' : ''}`
    + `Voice is deleted after ${config.keepAudioDays} days.\nPress "Don't record me" at any time and your recording is deleted.\n\nRecording: ${names || 'nobody yet'}${recordingText(active.progress)}`;
}
const card = () => ({ content: notice(active.recording), components: [buttons()], ...quiet });
const show = () => active?.message?.edit(card()).catch(() => {});
// Someone the bot knows nothing about yet still counts, so a scrim never stops while people are in it.
const peopleIn = channel => channel.guild.voiceStates.cache.filter(v => v.channelId === channel.id && v.id !== client.user.id && !v.member?.user.bot).map(v => v.id);
const nameOf = member => (store.names()[member.id] || member.displayName).replace(/\s+/g, ' ').trim() || 'Player';
const reply = (i, content) => i.reply({ content, flags: MessageFlags.Ephemeral, ...quiet });

async function start(i) {
  if (active || starting) return reply(i, 'Already recording. Type /scrim stop first.');
  const channel = i.member.voice.channel;
  if (!channel) return reply(i, 'Join a voice channel first, then type /scrim start.');
  starting = true;
  let connection;
  try {
    await i.deferReply();
    connection = joinVoiceChannel({ channelId: channel.id, guildId: channel.guild.id, adapterCreator: channel.guild.voiceAdapterCreator, selfDeaf: false, selfMute: true });
    connection.on('error', e => console.error('Voice connection:', e.message));
    try { await entersState(connection, VoiceConnectionStatus.Ready, 20_000); }
    catch { await i.editReply(`I could not join ${plain(channel.name)}. Check that I have the Connect permission there.`); return; }
    const recording = new Recording({ store, channel: channel.name, receiver: connection.receiver, manual: EndBehaviorType.Manual });
    const progress = new Progress({ ...recording.session, stage: 'recording' });
    live.set(progress.id, progress);
    active = { recording, connection, channel, message: null, progress, listening: null, unpost: null, asked: new Set(), emptyTimer: null, longTimer: setTimeout(() => stop('Stopped after five hours.'), LONGEST) };
    connection.on(VoiceConnectionStatus.Disconnected, async () => {
      try {
        await Promise.race([entersState(connection, VoiceConnectionStatus.Signalling, 5000), entersState(connection, VoiceConnectionStatus.Connecting, 5000)]);
      } catch { stop('I lost the voice channel, so I stopped.'); }
    });
    connection.on(VoiceConnectionStatus.Destroyed, () => stop('I left the voice channel, so I stopped.'));
    // The reply can only be edited for 15 minutes. The message behind it can be edited for the whole scrim.
    await i.editReply(card());
    active.message = await i.fetchReply();
    if (!active) return;
    recording.session.postTo = active.message.channelId;
    store.save(recording.session);
    active.listening = setInterval(() => progress.hear(recording.heard(), recording.clock()), 500);
    active.unpost = keepPosted(progress, () => show(), () => recordingText(progress), 15_000);
    for (const id of peopleIn(channel)) active.asked.add(id);
    console.log(`Recording in ${channel.name}`);
    openLive(progress.id);
  } catch (e) {
    if (active) { clearInterval(active.listening); active.unpost?.({ last: false }); live.delete(active.progress.id); store.remove(active.recording.finish().id); clearTimeout(active.longTimer); active = null; }
    throw e;
  } finally {
    starting = false;
    if (!active && connection && connection.state.status !== VoiceConnectionStatus.Destroyed) connection.destroy();
  }
}

async function stop(why = '') {
  if (!active) return null;
  const { recording, connection, message, emptyTimer, longTimer, progress, listening, unpost } = active;
  active = null;
  clearTimeout(emptyTimer); clearTimeout(longTimer); clearInterval(listening);
  progress.hear(recording.heard(), recording.clock());
  const session = recording.finish();
  progress.stop(session.tracks.map(t => t.name));
  if (connection.state.status !== VoiceConnectionStatus.Destroyed) connection.destroy();
  await unpost?.({ last: false });
  await message?.edit({ content: notice(recording, true), components: [buttons(true)], ...quiet }).catch(() => {});
  if (!session.tracks.length) {
    progress.fail('Nobody was recorded, so there is no transcript.');
    live.delete(session.id);
    store.remove(session.id);
    await message?.channel.send(`${why} Nobody was recorded, so there is no transcript.`.trim()).catch(() => {});
    return session;
  }
  console.log(`Stopped. ${session.tracks.length} players recorded.`);
  if (why) await message?.channel.send(`${why} Making the transcript now.`).catch(() => {});
  write({ id: session.id, channel: message?.channel });
  return session;
}

const work = queue(async ({ id, channel }) => {
  const session = store.get(id);
  if (!session) return;
  channel ??= session.postTo && await client.channels.fetch(session.postTo).catch(() => null);
  const progress = live.get(id);
  const say = content => channel?.send(typeof content === 'string' ? { content, ...quiet } : { ...content, ...quiet }).catch(e => console.error('Could not post in Discord:', e.message));
  openLive(id);
  const post = await say(writingText(progress));
  const unpost = keepPosted(progress, text => post?.edit({ content: text, ...quiet }), () => writingText(progress, { lines: config.postTranscript, plain }));
  const report = tell(progress);
  try {
    await transcribe({ report, python, root, folder: store.path(id), model: config.model, words: [config.words, ...session.tracks.map(t => t.name)].join(' ').trim() });
  } catch (e) {
    console.error(`Transcript failed: ${e.message}`);
    progress.fail('The recording is safe. Close the bot and start it again to retry.');
    await unpost();
    await say('The transcript failed. The recording is safe. Close the bot and start it again to retry.');
    return;
  }
  // Someone may have asked to be forgotten while this ran.
  const now = store.get(id), comms = store.transcript(id);
  if (!now?.tracks.length) { progress.fail('Everyone took their voice back, so there is no transcript.'); await unpost(); live.delete(id); store.remove(id); return; }
  comms.speakers = comms.speakers.filter(s => now.tracks.some(t => t.name === s.name));
  store.saveTranscript(id, comms);
  now.state = 'ready';
  store.save(now);
  store.sweep(now);
  const lines = comms.speakers.reduce((n, s) => n + s.segments.length, 0), logs = store.logs(now).length;
  const link = roomLink(store, config.port, id), watched = progress.watchers.size > 0;
  progress.ready(logs);
  await unpost();
  live.delete(id);
  console.log(`\nTranscript ready: ${lines} lines. ${logs ? `Found ${logs} game log${logs === 1 ? '' : 's'}.` : 'No game log found, so add it in Fight Room.'}\nFight Room: ${link}`);
  if (config.homeNetwork && homeAddress()) console.log(`From another computer at home: ${roomLink(store, config.port, id, homeAddress())}`);
  const text = `Transcript ready: ${lines} lines from ${comms.speakers.length} player${comms.speakers.length === 1 ? '' : 's'}. Open it in Fight Room on the computer running the bot.`;
  await say(config.postTranscript ? { content: text, files: [store.path(id, 'comms.json')] } : text);
  // Someone watching the Live page has a button to Fight Room, so their page is left alone.
  if (config.openBrowser && !watched) openBrowser(link);
});

// Puts a scrim in line. It shows as waiting until its turn comes.
function write(job) {
  const session = store.get(job.id);
  if (!live.has(job.id)) live.set(job.id, new Progress({ ...session, names: session.tracks.map(t => t.name) }));
  work(job);
}
// Passes every step on, and says the main ones in the window.
function tell(progress) {
  let stage = '', next = 10;
  return event => {
    progress.apply(event);
    const now = `${progress.stage}${progress.model?.state}`;
    if (event.type === 'model' && now !== stage) console.log(event.state === 'download' ? `Downloading the speech model ${event.name}. This happens once.` : `Speech model ${event.name} on the ${event.device === 'cuda' ? 'graphics card' : 'processor'}`);
    if (event.type === 'read' && progress.percent >= next) { console.log(`${progress.percent}% written, ${progress.lines.length} lines`); next = progress.percent - progress.percent % 10 + 10; }
    if (event.type === 'restart') next = 10;
    stage = now;
  };
}
function openLive(id) {
  const link = livePage(store, config.port, id);
  if (live.get(id)?.watchers.size) return;
  console.log(`Watch it live: ${link}`);
  if (config.homeNetwork && homeAddress()) console.log(`From another device at home: ${livePage(store, config.port, id, homeAddress())}`);
  if (config.openBrowser) openBrowser(link);
}

function openBrowser(link) {
  const [file, args] = process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', link]] : process.platform === 'darwin' ? ['open', [link]] : ['xdg-open', [link]];
  execFile(file, args, () => {});
}

// A spare PC that nobody touches would go to sleep in the middle of a scrim.
function stayAwake() {
  if (process.platform !== 'win32') return;
  const script = `$p = Add-Type -PassThru -Name Power -Namespace VoiceStat -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);'; `
    + `[void]$p::SetThreadExecutionState([uint32]2147483649); Wait-Process -Id ${process.pid}`;
  spawn('powershell', ['-NoProfile', '-Command', script], { stdio: 'ignore', windowsHide: true }).on('error', () => {}).unref();
}

const commands = {
  start,
  async stop(i) {
    if (!active) return reply(i, 'Nothing is being recorded.');
    if (i.guildId !== active.channel.guild.id || (i.member.voice.channelId !== active.channel.id && peopleIn(active.channel).length)) return reply(i, 'Only someone in the voice channel can stop the recording.');
    await i.deferReply();
    const session = await stop();
    await i.editReply(session?.tracks.length ? 'Stopped. Making the transcript now.' : 'Stopped.');
  },
  async name(i) {
    const name = i.options.getString('name').replace(/#\d+$/, '').replace(/\s+/g, ' ').trim();
    if (!name) return reply(i, 'That name is empty.');
    store.setName(i.user.id, name);
    await reply(i, `Saved. You will show up as ${plain(name)} from the next recording.`);
  },
  async forget(i) {
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    if (active?.recording.live.has(i.user.id)) { active.recording.decline(i.user.id); show(); }
    for (const [id, progress] of live) for (const t of store.get(id)?.tracks || []) if (t.userId === i.user.id) progress.drop(t.name);
    const count = store.forget(i.user.id);
    await i.editReply(`Deleted your voice and lines from ${count} saved scrim${count === 1 ? '' : 's'}. Files already downloaded or posted in Discord are not affected.`);
  }
};

async function press(i) {
  if (!active || i.message.id !== active.message?.id) return reply(i, 'That recording is over.');
  if (i.customId === 'decline') {
    active.recording.decline(i.user.id);
    await reply(i, 'You are not being recorded. Anything recorded of you in this scrim is deleted.');
  } else {
    if (i.member.voice.channelId !== active.channel.id) return reply(i, `Join ${plain(active.channel.name)} first.`);
    active.recording.agree(i.user.id, nameOf(i.member));
    await reply(i, 'You are being recorded.');
  }
  show();
}

client.on(Events.InteractionCreate, async i => {
  try {
    if (i.isChatInputCommand() && i.commandName === 'scrim' && i.inCachedGuild()) await commands[i.options.getSubcommand()](i);
    else if (i.isButton() && i.inCachedGuild()) await press(i);
  } catch (e) {
    console.error(e);
    const content = 'Something went wrong. The window running the bot says what.';
    await (i.deferred ? i.editReply(content) : i.replied ? null : reply(i, content))?.catch(() => {});
  }
});

client.on(Events.VoiceStateUpdate, (before, after) => {
  if (!active || after.guild.id !== active.channel.guild.id) return;
  if (after.id === client.user.id) {
    if (after.channelId && after.channelId !== active.channel.id) stop('I was moved to another channel, so I stopped.');
    return;
  }
  if (peopleIn(active.channel).length) { clearTimeout(active.emptyTimer); active.emptyTimer = null; }
  else active.emptyTimer ??= setTimeout(() => stop('Everyone left, so I stopped.'), EMPTY_FOR);
  if (after.channelId === active.channel.id && before.channelId !== after.channelId && !after.member?.user.bot && !active.asked.has(after.id) && !active.recording.answered(after.id)) {
    active.asked.add(after.id);
    active.message?.reply({ content: `<@${after.id}> press Agree here if you want to be in the recording.`, allowedMentions: { users: [after.id] } }).catch(() => {});
  }
});

const register = guild => guild.commands.set([COMMAND]).catch(e => console.error(`Could not add commands to ${guild.name}: ${e.message}`));
client.on(Events.GuildCreate, register);
client.once(Events.ClientReady, async () => {
  await Promise.all(client.guilds.cache.map(register));
  const invite = `https://discord.com/oauth2/authorize?client_id=${client.application.id}&scope=bot+applications.commands&permissions=1149952`;
  console.log(client.guilds.cache.size ? `\nReady in ${client.guilds.cache.map(g => g.name).join(', ')}. Type /scrim start in Discord.` : `\nAdd the bot to your server with this link:\n${invite}`);
  console.log(config.logFolder ? `Game logs: ${config.logFolder}` : 'No Overwatch log folder on this computer. Add the game log in Fight Room yourself.');
  console.log('Leave this window open. Close it to turn the bot off.\n');
});

let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  // The transcript is made the next time the bot starts.
  active?.recording.finish();
  await client.destroy().catch(() => {});
  process.exit(0);
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, close);
process.on('unhandledRejection', e => console.error(e));

try {
  await serve({ store, site: join(root, 'dist'), port: config.port, homeNetwork: config.homeNetwork, live });
} catch (e) {
  console.error(e.code === 'EADDRINUSE' ? 'The bot is already running in another window.' : e.message);
  process.exit(1);
}
stayAwake();
store.cleanAudio(config.keepAudioDays);
setInterval(() => store.cleanAudio(config.keepAudioDays), 6 * 60 * 60 * 1000).unref();
try { await client.login(config.token); }
catch (e) {
  console.error(e.code === 'TokenInvalid' ? 'Discord did not accept the token. Delete bot/.env and start again to enter a new one.' : `Could not reach Discord: ${e.message}`);
  process.exit(1);
}
// Finish anything a closed window or a crash left behind.
for (const s of store.list().reverse()) {
  store.sweep(s);
  if (s.state === 'ready') continue;
  if (s.state === 'recording') { s.state = 'recorded'; s.endedAt ??= new Date(store.lastWrite(s)).toISOString(); store.save(s); }
  if (s.tracks.length) write({ id: s.id }); else store.remove(s.id);
}
