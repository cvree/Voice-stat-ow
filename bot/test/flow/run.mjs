// Runs the whole bot against a made-up Discord: one scrim from /scrim start to /scrim forget. Started by flow.test.mjs.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { demoSegments } from '../../../site/room/demo.js';
import { Store } from '../../store.mjs';

const here = name => new URL(`./${name}`, import.meta.url).href, instead = { 'discord.js': here('discord.mjs'), '@discordjs/voice': here('voice.mjs'), './transcribe.mjs': here('tools.mjs') };
registerHooks({ resolve: (what, context, next) => /\/bot\/(bot|speaker)\.mjs$/.test(context.parentURL || '') && instead[what] ? { url: instead[what], shortCircuit: true } : next(what, context) });

const folder = mkdtempSync(join(tmpdir(), 'voice-stat-'));
Object.assign(process.env, { DISCORD_TOKEN: 'x', DATA_FOLDER: folder, LOG_FOLDER: mkdtempSync(join(tmpdir(), 'voice-stat-')), PORT: '0', OPEN_BROWSER: 'no', COACH: 'yes', POST_TRANSCRIPT: 'no' });

const NAMES = [...new Set(demoSegments().map(s => s.speaker))], posts = [];
const streams = new Map(), receiver = { subscribe(id) { const s = new EventEmitter(); s.destroy = () => {}; streams.set(id, s); return s; } };
const message = (content, id = `m${posts.length + 1}`) => { const m = { id, channelId: 'text', ...shape(content), channel: text, edit: async c => Object.assign(m, shape(c)), reply: async c => text.send(c) }; posts.push(m); return m; };
const shape = c => typeof c === 'string' ? { content: c } : { ...(c.content !== undefined && { content: c.content }), ...(c.components && { components: c.components.map(r => r.toJSON()) }) };
const text = { id: 'text', send: async c => { const m = message(c); await globalThis.fake.posting?.(m); return m; }, messages: { edit: async (id, c) => Object.assign(posts.find(m => m.id === id), shape(c)) } };
const guild = { id: 'g', name: 'Harbor', commands: { set: async () => {} }, voiceStates: { cache: new Map() } };
guild.voiceStates.cache.filter = f => [...guild.voiceStates.cache.values()].filter(f);
const room = { id: 'voice', name: 'Scrim', guild, permissionsFor: () => ({ has: () => true }) };
NAMES.forEach((_, i) => guild.voiceStates.cache.set(String(i), { id: String(i), channelId: 'voice' }));
globalThis.fake = { guild, receiver, did: [], length: 20, channels: { text, voice: room } };
const { did } = globalThis.fake;

// Only the clock the recording uses is moved, so a map takes no time here.
const real = performance.now.bind(performance); let skipped = 0;
performance.now = () => real() + skipped * 1000;

const member = i => ({ id: String(i), displayName: NAMES[i], voice: { channelId: 'voice', channel: room } });
async function act(i, what, set) {
  const said = [], hidden = [], files = [], button = typeof what === 'object';
  const event = { user: { id: String(i) }, member: member(i), guildId: 'g', deferred: false, replied: false, inCachedGuild: () => true, isChatInputCommand: () => !button, isButton: () => button, commandName: 'scrim',
    options: { getSubcommand: () => what, getString: () => set }, customId: what.press, message: what.on,
    deferReply: async o => { event.deferred = true; hidden.push(Boolean(o?.flags)); }, reply: async c => { event.replied = true; hidden.push(Boolean(c.flags)); said.push(c.content); }, editReply: async c => { files.push(...c.files || []); said.push(c.content ?? c); if (c.components) event.post = message(c); }, fetchReply: async () => event.post };
  globalThis.fake.client.emit('interactionCreate', event);
  await until(() => said.length, `an answer to ${what.press || what}`);
  return Object.assign(said, { post: event.post, hidden, files });
}
async function until(test, what) { for (let i = 0; i < 400; i++) { const x = test(); if (x) return x; await new Promise(r => setTimeout(r, 10)); } throw new Error(`Waited for ${what}. Did: ${did.join(', ')}. Posts: ${posts.map(p => p.content).join(' | ')}`); }
const store = () => new Store(folder);
const find = re => posts.find(p => re.test(p.content)), press = (id, on) => ({ press: id, on });
const label = m => m?.components?.[0]?.components.map(c => c.label).join(), talk = () => { for (const s of streams.values()) s.emit('data', Buffer.from([0xf8, 1, 2, 3])); };

await import('../../bot.mjs');
await until(() => globalThis.fake.client?.listenerCount('interactionCreate'), 'the bot');
assert.match((await act(0, 'map'))[0], /Nothing is being recorded/);
assert.match((await act(0, 'me'))[0], /Nothing here yet/);
await act(0, 'start');
const card = find(/Want your voice/);
assert.equal(label(card), "Agree,Don't record me,Map over");
assert.match(card.content, /posts one job per player in this channel, with lines you said, and can replay short clips of you in the voice channel/);
for (let i = 0; i < NAMES.length; i++) await act(i, press('agree', card));
await act(0, 'voice', 'on');
skipped += 20; talk();
assert.match((await act(0, press('map', card)))[0], /only just begun/);

// Map 1: the debrief lands, the coach speaks by itself, and it is muted again.
skipped += 700; talk();
assert.match((await act(0, press('map', card)))[0], /Map 1 is over/);
const first = await until(() => find(/^\*\*Map 1\*\*\nI heard/), 'the first debrief');
await until(() => did.at(-1) === 'mute', 'the coach to finish');
assert.deepEqual(did, ['join muted', 'write map-1.json start cut', 'speak 1', 'unmute', 'play ogg/opus', 'mute']);
assert.equal(label(first), 'Hear the coach');

// Each player can ask for their own counts, and only for their own.
const [me, other] = [await act(2, 'me'), await act(1, 'me')], file = said => JSON.parse(said.files[0].attachment);
assert.match(me[0], /^\*\*Your objective: .+\*\*\nNothing counted yet\. 40 more chances, over at least 4 more evenings, until your starting number is set\./);
assert.ok(me.hidden.every(Boolean) && me[0].includes('https://cvree.github.io/Voice-stat-ow/player/') && !posts.some(p => /Your objective/.test(p.content)));
assert.deepEqual([file(me).format, file(me).player, file(me).maps.length, file(other).player], ['voice-stat-player', NAMES[2], 1, NAMES[1]]);
assert.ok(file(me).maps[0].counts.answer.n > 0 && JSON.stringify(file(me)).includes(`"by":"${NAMES[0]}"`));
const chances = file(me).maps[0].counts;
assert.ok(chances.answer && file(await act(0, 'me')).maps[0].counts.answered, 'everyone on the call was recorded');

// Pressing the button plays it, pressing it again stops it.
did.length = 0; globalThis.fake.length = 5000;
const hearId = first.components[0].components[0].custom_id;
act(1, press(hearId, first)); await until(() => did.includes('play ogg/opus'), 'the button');
assert.match((await act(2, press(hearId, first)))[0], /Stopped/);
assert.deepEqual(did, ['unmute', 'play ogg/opus', 'mute']);
globalThis.fake.length = 20;

// Someone leaves the recording: the debrief in Discord is made again without them.
assert.ok(first.content.includes(`**${NAMES[0]}**`));
await act(0, press('decline', card));
assert.ok(!first.content.includes(`**${NAMES[0]}**`) && /I heard/.test(first.content));

// Their words are gone from everyone's file. What the others did still counts.
const without = await act(2, 'me');
assert.ok(!JSON.stringify(file(without)).includes(`"by":"${NAMES[0]}"`));
assert.deepEqual(file(without).maps[0].counts, chances);
assert.match((await act(0, 'me'))[0], /Nothing here yet/);

// Map 2, with voice off, then stop: only what is left is written.
await act(1, 'voice', 'off'); did.length = 0;
skipped += 700; talk();
await act(1, 'map');
await until(() => did.includes('speak 2'), 'the second debrief');
skipped += 30; talk();
await act(1, 'stop');
await until(() => find(/^Transcript ready/), 'the transcript');
await new Promise(r => setTimeout(r, 100));
assert.deepEqual(did, ['write map-2.json later cut', 'speak 2', 'leave', 'write map-3.json later end']);
assert.ok(!find(/^\*\*Map 3\*\*/));

// After the scrim it comes back only to play, and leaves. The first map's sound went with the player who left.
did.length = 0;
await act(1, press(hearId, first));
await until(() => did.at(-1) === 'leave', 'the bot to leave again');
assert.deepEqual(did, ['speak 1', 'join muted', 'unmute', 'play ogg/opus', 'mute', 'leave']);

// The sound is ready again, but by now the bot has been called somewhere else: it must not follow the old button.
const recorded = store().get(first.components[0].components[0].custom_id.split(':')[1]);
store().dropSpoken(recorded.id, 1); did.length = 0;
let meanwhile; globalThis.fake.speaking = async () => { globalThis.fake.speaking = null; meanwhile = await act(3, 'start'); skipped += 1; };
const late = await act(1, press(hearId, first));
assert.match(late[0], /It is ready\. Press the button again/);
assert.deepEqual(did, ['speak 1', 'join muted']);
const second = meanwhile.post;

// Someone takes their voice back in the moment the debrief is being posted, and again while it is being spoken.
for (const i of [1, 2, 3]) await act(i, press('agree', second));
skipped += 700; talk(); did.length = 0;
globalThis.fake.posting = async m => { if (/I heard/.test(m.content)) { globalThis.fake.posting = null; assert.ok(m.content.includes(`**${NAMES[1]}**`)); await act(1, press('decline', second)); } };
let drop; globalThis.fake.speaking = async () => { globalThis.fake.speaking = null; drop = await act(3, press('decline', second)); };
await act(2, 'map');
const changed = await until(() => posts.findLast(m => /I heard/.test(m.content) && m !== first && !m.content.includes(`**${NAMES[1]}**`)), 'the changed debrief');
await until(() => label(changed) === 'Hear the coach' && did.filter(x => x === 'speak 1').length === 2, 'the voice to be made again');
assert.match(drop[0], /is deleted\.$/);
assert.ok(!changed.content.includes(`**${NAMES[3]}**`) && changed.content.includes(`**${NAMES[2]}**`));

// Pressing Don't record me in the same moment as stop still takes the voice out.
skipped += 10; talk();
const [left] = await Promise.all([act(2, press('decline', second)), act(2, 'stop')]);
assert.match(left[0], /is deleted\./);
assert.ok(store().list().every(s => s.id === recorded.id || !s.tracks.length));

assert.match((await act(2, 'forget'))[0], /from 1 saved scrim\./);
assert.ok(!first.content.includes(`**${NAMES[2]}**`));
assert.match((await act(2, 'me'))[0], /Nothing here yet/);
assert.equal(file(await act(4, 'me')).maps.length, 2);
console.log('The whole evening worked.');
process.exit(0);
