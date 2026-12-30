import { execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { EndBehaviorType, VoiceConnectionStatus, entersState, joinVoiceChannel } from '@discordjs/voice';
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, Client, Events, GatewayIntentBits, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { coachAgain, coachMap, debriefText, joinMaps, linesOf, maySpeak, unwritten, writeMap } from './coach.mjs';
import { config, python, root } from './config.mjs';
import { fileOf, mapsOf, meText } from './player.mjs';
import { Progress, keepPosted, recordingText, writingText } from './progress.mjs';
import { coachPage, homeAddress, livePage, roomLink, serve } from './server.mjs';
import { Recording } from './session.mjs';
import { Speaker } from './speaker.mjs';
import { Store } from './store.mjs';
import { queue, speak, transcribe } from './transcribe.mjs';

const LONGEST = 5 * 60 * 60 * 1000, EMPTY_FOR = 60 * 1000;
const store = new Store(config.data, config.logFolder);
const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates] });
let active = null, starting = false;
const live = new Map(); // Scrims being recorded or written down, by id, for the Live page.
const reading = new Set(); // Progress of single maps being read while the recording goes on.
const speaker = new Speaker();

const COMMAND = new SlashCommandBuilder().setName('scrim').setDescription('Record scrim comms for Fight Room')
  .addSubcommand(s => s.setName('start').setDescription('Join your voice channel and ask who wants to be recorded'))
  .addSubcommand(s => s.setName('stop').setDescription('Stop recording and make the transcript'))
  .addSubcommand(s => s.setName('map').setDescription('The map is over: get the debrief while the recording goes on'))
  .addSubcommand(s => s.setName('voice').setDescription('Should the coach speak in voice after each map?')
    .addStringOption(o => o.setName('set').setDescription('Off: it only speaks when someone presses the button').setRequired(true).addChoices({ name: 'on', value: 'on' }, { name: 'off', value: 'off' })))
  .addSubcommand(s => s.setName('name').setDescription('Set your Overwatch name so Fight Room knows you')
    .addStringOption(o => o.setName('name').setDescription('Your name in the game, without the numbers').setRequired(true).setMaxLength(32)))
  .addSubcommand(s => s.setName('me').setDescription('Your objective, your counts and your player file. Only you see it'))
  .addSubcommand(s => s.setName('forget').setDescription('Delete your voice, your lines and your counts from every saved scrim'));

const buttons = (disabled = false) => new ActionRowBuilder().addComponents(
  new ButtonBuilder().setCustomId('agree').setLabel('Agree').setStyle(ButtonStyle.Success).setDisabled(disabled),
  new ButtonBuilder().setCustomId('decline').setLabel("Don't record me").setStyle(ButtonStyle.Secondary).setDisabled(disabled),
  ...(config.coach ? [new ButtonBuilder().setCustomId('map').setLabel('Map over').setStyle(ButtonStyle.Primary).setDisabled(disabled)] : []));
const hearButton = (id, n, ready = true) => new ActionRowBuilder().addComponents(
  new ButtonBuilder().setCustomId(`hear:${id}:${n}`).setLabel(ready ? 'Hear the coach' : 'Getting the voice ready').setStyle(ButtonStyle.Primary).setDisabled(!ready));
const quiet = { allowedMentions: { parse: [] } };
// Names are other people's text, so they must not turn into Discord formatting.
const plain = s => s.replace(/[\\`*_~|<>@#[\]()]/g, '\\$&');

function notice(recording, over = false) {
  const names = recording.names().map(plain).join(', ');
  if (over) return `Recording stopped. Recorded: ${names || 'nobody'}.`;
  return `**Want your voice in the scrim review?** Only people who press Agree are recorded.\n`
    + `The recording and transcript are kept on the computer running this bot. ${config.postTranscript ? 'The transcript is also posted in this channel. ' : ''}`
    + (config.coach ? 'After each map the coach posts one job per player in this channel, with lines you said, and can replay short clips of you in the voice channel. It stays silent while you play. It also keeps counts for each player. Only that player can get theirs, with /scrim me. ' : '')
    + `Voice is deleted after ${config.keepAudioDays} days.\nPress "Don't record me" at any time and your recording is deleted.\n\nRecording: ${names || 'nobody yet'}${recording.session.maps.length ? `\nMaps done: ${recording.session.maps.length}` : ''}${recordingText(active.progress)}`;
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
    await silence();
    connection = joinVoiceChannel({ channelId: channel.id, guildId: channel.guild.id, adapterCreator: channel.guild.voiceAdapterCreator, selfDeaf: false, selfMute: true });
    connection.on('error', e => console.error('Voice connection:', e.message));
    try { await entersState(connection, VoiceConnectionStatus.Ready, 20_000); }
    catch { await i.editReply(`I could not join ${plain(channel.name)}. Check that I have the Connect permission there.`); return; }
    const recording = new Recording({ store, channel: channel.name, guildId: channel.guild.id, receiver: connection.receiver, manual: EndBehaviorType.Manual });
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
    Object.assign(recording.session, { postTo: active.message.channelId, voiceId: channel.id });
    store.save(recording.session);
    active.listening = setInterval(() => { recording.here(peopleIn(channel)); progress.hear(recording.heard(), recording.clock()); }, 500);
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
  // Closed before anything is waited for, so nobody can take their voice out of a recording that is half ended.
  progress.hear(recording.heard(), recording.clock());
  const session = recording.finish();
  progress.stop(session.tracks.map(t => t.name));
  await speaker.stop();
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
  write({ id: session.id, channel: message?.channel, pressed: Date.now() });
  return session;
}

/* ---------- After a map ---------- */
const sayIn = channel => content => channel?.send(typeof content === 'string' ? { content, ...quiet } : { ...content, ...quiet }).catch(e => console.error('Could not post in Discord:', e.message));
const channelOf = async (session, channel) => channel ?? (session.postTo && await client.channels.fetch(session.postTo).catch(() => null)) ?? null;
const listenBack = (session, report) => job => transcribe({ ...job, report, python, root, model: config.model, words: [config.words, ...session.tracks.map(t => t.name)].join(' ').trim() });

async function mapOver() {
  const { recording, message, channel } = active;
  recording.here(peopleIn(channel));
  const map = recording.cut();
  if (!map) return null;
  await speaker.stop();
  show();
  work({ id: recording.session.id, n: map.n, channel: message?.channel, pressed: Date.now() });
  return map;
}

// One map, while the recording goes on.
async function oneMap({ id, n, channel, pressed }) {
  const session = store.get(id);
  if (!session || store.map(id, n)) return;
  const map = session.maps.find(m => m.n === n), names = session.tracks.map(t => t.name);
  const progress = new Progress({ ...session, names }), say = sayIn(channel);
  reading.add(progress);
  const post = await say(`**Map ${n}** is over. The coach is listening back.`);
  const unpost = keepPosted(progress, text => post?.edit({ content: `**Map ${n}**\n${text}`, ...quiet }), () => writingText(progress, { lines: config.postTranscript, plain }));
  try {
    await writeMap({ store, id, n, transcribe: listenBack(session, tell(progress)) });
  } catch (e) {
    console.error(`Map ${map.n} failed: ${e.message}`);
    await unpost({ last: false });
    await post?.edit({ content: `I could not read map ${n}. I will try again after /scrim stop.`, ...quiet }).catch(() => {});
    return;
  } finally { reading.delete(progress); }
  progress.ready(0);
  await unpost();
  // Read again, because someone may have pressed "Don't record me" a moment ago.
  const now = store.get(id);
  if (!now) return;
  if (coachMap(store, now, n)) await debrief({ id, n, channel, pressed });
  else await say(`I could not hear anyone on map ${n}.`);
}

// Posts what the coach found, then makes it into sound.
async function debrief({ id, n, channel, pressed = 0 }) {
  const report = store.report(id, n), session = store.get(id);
  if (!report || !session) return;
  const post = await sayIn(channel)({ content: debriefText(report, { n, plain }), components: report.fights.length ? [hearButton(id, n, false)] : [] });
  if (post) store.setPost(id, n, post.id, report.fights.length > 0);
  console.log(`Debrief of map ${n}: ${coachPage(store, config.port, id, n)}`);
  // Someone may have taken their voice back while Discord was posting it.
  if (JSON.stringify(store.report(id, n)) !== JSON.stringify(report)) await post?.edit(debriefCard(id, n, false)).catch(() => {});
  const path = store.report(id, n)?.fights.length ? await voiceOver(id, n) : null;
  if (post) {
    await post.edit({ components: path ? [hearButton(id, n)] : [] }).catch(() => {});
    store.setPost(id, n, post.id);
  }
  const now = store.get(id);
  if (!path || !now || !maySpeak({ on: store.speaks(now.guildId), pressed, now: Date.now(), session: now, n, newGame: store.newLog(pressed) })) return;
  const room = active ? active.recording.session.id === id && active.channel : now.voiceId && await client.channels.fetch(now.voiceId).catch(() => null);
  if (room && peopleIn(room).length && maySpeakIn(room)) playIn(room, path, `${id}:${n}`).catch(e => console.error('Could not speak:', e.message));
}
// The debrief as it is now, for a message that is already in Discord.
function debriefCard(id, n, ready = true) {
  const report = store.report(id, n);
  return { content: report ? debriefText(report, { n, plain }) : `**Map ${n}**\nThis debrief was taken down.`, components: report?.fights.length ? [hearButton(id, n, ready)] : [], ...quiet };
}

const making = new Map();
// The debrief as a sound file, made if it is not there. Null when it cannot be made.
function voiceOver(id, n) {
  const key = `${id}:${n}`;
  if (!making.has(key)) making.set(key, make().finally(() => making.delete(key)));
  return making.get(key);
  async function make() {
    for (let turn = 0; turn < 2; turn++) {
      // The players count too: the report can stay the same while a voice in one of its clips is taken back.
      const state = () => JSON.stringify([store.report(id, n), store.get(id)?.tracks.map(t => [t.userId, t.file])]);
      const ready = store.spoken(id, n), before = state();
      if (ready) return ready;
      if (!store.report(id, n)) return null;
      store.speaking.add(key);
      let broke = null;
      try { await speak({ python, root, folder: store.path(id), n, voice: config.coachVoice, models: join(config.data, 'voice') }); }
      catch (e) { broke = e; }
      finally { store.speaking.delete(key); }
      const now = store.get(id);
      if (!now) return null;
      if (broke || state() !== before) store.dropSpoken(id, n);
      store.sweep(now);
      if (state() !== before) continue; // Someone took their voice back while it was being made.
      if (broke) console.error(`The coach has no voice: ${broke.message}`);
      return store.spoken(id, n);
    }
    return null;
  }
}

/* ---------- Speaking ---------- */
const maySpeakIn = channel => channel.permissionsFor(client.user)?.has([PermissionFlagsBits.Connect, PermissionFlagsBits.Speak]) ?? false;
let visit = null; // Joined only to play a debrief, after the recording has ended.
async function playIn(channel, path, name) {
  if (!active) while (visit) await silence();
  // A recording may have started, ended or moved since this was asked for.
  if (starting || active && active.channel.id !== channel.id) return false;
  if (active) return speaker.play(active.connection, path, name);
  const mine = visit = { off: false, done: null };
  mine.done = (async () => {
    const connection = joinVoiceChannel({ channelId: channel.id, guildId: channel.guild.id, adapterCreator: channel.guild.voiceAdapterCreator, selfDeaf: true, selfMute: true });
    connection.on('error', e => console.error('Voice connection:', e.message));
    try {
      await entersState(connection, VoiceConnectionStatus.Ready, 20_000);
      return mine.off ? false : await speaker.play(connection, path, name);
    } finally {
      if (connection.state.status !== VoiceConnectionStatus.Destroyed) connection.destroy();
      if (visit === mine) visit = null;
    }
  })();
  return mine.done;
}
async function silence() {
  if (visit) visit.off = true;
  await speaker.stop();
  await visit?.done?.catch(() => {});
}

const STILL_WANTED = 60_000;
const elsewhere = channel => starting ? 'I am just joining a call. Press it again in a moment.' : active && active.channel.id !== channel.id ? `I am recording in ${plain(active.channel.name)}. Join me there.` : '';
async function hear(i) {
  const [, id, number] = i.customId.split(':'), n = Number(number), name = `${id}:${n}`, session = store.get(id), channel = i.member.voice.channel;
  if (!session || session.guildId !== i.guildId || !store.report(id, n)) return reply(i, 'That debrief is gone.');
  if (!channel) return reply(i, 'Join a voice channel first, then press it again.');
  if (elsewhere(channel)) return reply(i, elsewhere(channel));
  if (speaker.now?.name === name) { await speaker.stop(); return reply(i, 'Stopped.'); }
  if (!maySpeakIn(channel)) return reply(i, `I need the Connect and Speak permissions in ${plain(channel.name)}.`);
  if (!store.spoken(id, n) && !session.tracks.some(t => existsSync(store.path(id, t.file)))) return reply(i, `Voice is deleted after ${config.keepAudioDays} days, so this one can only be read.`);
  const pressed = Date.now(), recording = active?.recording, maps = recording?.session.maps.length;
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const path = await voiceOver(id, n);
  // Making it can take a while, and by now the next map may be on.
  if (elsewhere(channel)) return i.editReply(elsewhere(channel));
  if (i.member.voice.channelId !== channel.id) return i.editReply('It is ready. Join a voice channel and press the button again.');
  if (path && active && (active.recording !== recording || active.recording.session.maps.length !== maps || Date.now() - pressed > STILL_WANTED)) return i.editReply('It is ready. Press the button again to hear it.');
  if (!path) return i.editReply('I could not make the sound. The window running the bot says why.');
  await i.editReply('Playing. Press the button again to stop it.');
  await playIn(channel, path, name);
}

// Debriefs that named someone who took their voice back are made again without them, in Discord too.
async function without(sessions) {
  for (const { session, n } of coachAgain(store, sessions)) {
    const post = store.posts(session.id)[n], channel = post && await channelOf(session);
    await channel?.messages.edit(post.id, debriefCard(session.id, n, !post.waiting)).catch(() => {});
  }
}
// The window was closed while a voice was being made. The button makes it when someone presses it.
async function freeButtons() {
  for (const session of store.list()) for (const [n, post] of Object.entries(store.posts(session.id))) {
    if (!post.waiting) continue;
    const channel = await channelOf(session);
    await channel?.messages.edit(post.id, debriefCard(session.id, Number(n))).then(() => store.setPost(session.id, n, post.id)).catch(() => {});
  }
}

/* ---------- After the scrim ---------- */
const work = queue(async job => job.n ? oneMap(job) : wholeScrim(job));

async function wholeScrim({ id, channel, pressed }) {
  const session = store.get(id);
  if (!session) return;
  channel = await channelOf(session, channel);
  const progress = live.get(id), say = sayIn(channel);
  openLive(id);
  const post = await say(writingText(progress));
  const unpost = keepPosted(progress, text => post?.edit({ content: text, ...quiet }), () => writingText(progress, { lines: config.postTranscript, plain }));
  const report = tell(progress);
  const marked = store.get(id), left = marked ? unwritten(store, marked) : [];
  if (marked) store.save(marked);
  try {
    for (const { n } of left) {
      const soFar = store.get(id);
      if (!soFar) break;
      progress.keep(soFar.maps.flatMap(m => linesOf(store.map(id, m.n))).map(({ speaker, ...line }) => ({ who: speaker, ...line })));
      await writeMap({ store, id, n, transcribe: listenBack(session, report) });
    }
  } catch (e) {
    console.error(`Transcript failed: ${e.message}`);
    progress.fail('The recording is safe. Close the bot and start it again to retry.');
    await unpost();
    await say('The transcript failed. The recording is safe. Close the bot and start it again to retry.');
    return;
  }
  // Someone may have asked to be forgotten while this ran.
  const now = store.get(id);
  if (!now?.tracks.length) { progress.fail('Everyone took their voice back, so there is no transcript.'); await unpost(); live.delete(id); store.remove(id); return; }
  const comms = joinMaps(store, now);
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
  if (!config.coach) return;
  for (const { n } of now.maps) {
    const latest = store.get(id);
    if (latest && !store.posts(id)[n] && (store.report(id, n) || coachMap(store, latest, n))) await debrief({ id, n, channel, pressed });
  }
}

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

// Says why not, or nothing when this person may.
function refusal(i, what) {
  if (!active) return 'Nothing is being recorded.';
  if (i.guildId !== active.channel.guild.id || (i.member.voice.channelId !== active.channel.id && peopleIn(active.channel).length)) return `Only someone in the voice channel can ${what}.`;
  return '';
}
async function endMap(i) {
  const no = config.coach ? refusal(i, 'end the map') : 'The coach is turned off on this bot.';
  if (no) return reply(i, no);
  const map = await mapOver();
  return reply(i, map ? `Map ${map.n} is over. The debrief comes here soon. Recording goes on.` : 'This map has only just begun, so there is nothing to coach yet.');
}

const commands = {
  start,
  map: endMap,
  async voice(i) {
    const on = i.options.getString('set') === 'on';
    store.setSpeaks(i.guildId, on);
    if (!on) await speaker.stop();
    await reply(i, on ? 'The coach will speak in voice after each map, if the debrief is ready within four minutes. It stays silent while you play.' : 'The coach only speaks when someone presses Hear the coach.');
  },
  async stop(i) {
    const no = refusal(i, 'stop the recording');
    if (no) return reply(i, no);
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
  // Answers the person who typed it, about themselves. There is no way to ask for someone else.
  async me(i) {
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const maps = mapsOf(store, i.guildId, i.user.id);
    await i.editReply({ content: meText(maps), ...(maps.length && { files: [{ attachment: fileOf(nameOf(i.member), maps), name: 'voice-stat-player.json' }] }), ...quiet });
  },
  async forget(i) {
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    if (active?.recording.live.has(i.user.id)) await leaveOut(i.user.id, active.recording);
    await silence();
    for (const [id, progress] of live) for (const t of store.get(id)?.tracks || []) if (t.userId === i.user.id) progress.drop(t.name);
    const sessions = store.forget(i.user.id), count = sessions.length;
    await without(sessions);
    await i.editReply(`Deleted your voice, lines and counts from ${count} saved scrim${count === 1 ? '' : 's'}. Debriefs that named you were made again without you. Files already downloaded or posted in Discord are not affected.`);
  }
};

// "Don't record me" also takes the player out of the maps that were coached already.
// The recording is the one the button was on, also if it has ended since. Returns what to tell them.
async function leaveOut(userId, recording) {
  const { id } = recording.session, on = recording.session.state === 'recording', session = on ? recording.session : store.get(id);
  const mine = session?.tracks.find(t => t.userId === userId);
  if (on) recording.decline(userId);
  else if (mine) store.dropTrack(session, userId);
  if (active?.recording === recording) show();
  if (!mine) return 'You are not being recorded.';
  // While recording, the Live page follows the recording itself.
  for (const progress of [...reading, ...(on ? [] : [live.get(id)])]) if (progress?.id === id) progress.drop(mine.name);
  await speaker.stop();
  await without([session]);
  return existsSync(store.path(id, mine.file)) ? 'You are not being recorded. Your lines are deleted. Your voice file is in use and is deleted as soon as that ends.'
    : 'You are not being recorded. Anything recorded of you in this scrim is deleted.';
}

async function press(i) {
  if (i.customId.startsWith('hear:')) return hear(i);
  if (!active || i.message.id !== active.message?.id) return reply(i, 'That recording is over.');
  if (i.customId === 'map') return endMap(i);
  if (i.customId === 'decline') {
    const { recording } = active;
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    return i.editReply(await leaveOut(i.user.id, recording));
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
  const invite = `https://discord.com/oauth2/authorize?client_id=${client.application.id}&scope=bot+applications.commands&permissions=3247104`;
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
freeButtons().catch(e => console.error(e));
// Finish anything a closed window or a crash left behind.
for (const s of store.list().reverse()) {
  store.sweep(s);
  if (s.state === 'ready') continue;
  if (s.state === 'recording') { s.state = 'recorded'; s.endedAt ??= new Date(store.lastWrite(s)).toISOString(); store.save(s); }
  if (s.tracks.length) write({ id: s.id }); else store.remove(s.id);
}
