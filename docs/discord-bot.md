# Discord bot

New here? [See it work first](../automation/).

The bot sits in your voice channel, records the players who agree, coaches each map, writes the transcript and opens it in Fight Room. It runs on your own computer, so there is nothing to pay for: no server, no subscription and no AI service.

**Not tested yet:** a real Discord call. Everything after the voice arrives has been run from start to finish with generated voices. Do a [ten-minute test call](#the-soak-test-that-decides-the-capture-path) before you trust it with a scrim.

## Set it up once

You need a Windows PC that stays on during the scrim. The PC you play on works best, because the bot can then find the game log too.

1. [Download this project](https://github.com/cvree/Voice-stat-ow/archive/refs/heads/main.zip) and unzip it.
2. Open the `bot` folder and double-click `start.bat`. It installs Node.js and Python if they are missing. If it does, close the window when it says so and open it again.
3. It asks for a bot token. Open the [Discord developer page](https://discord.com/developers/applications), press New Application, open Bot, press Reset Token, and paste the token into the window. Anyone with the token controls your bot, so never share it.
4. On the same Discord page, turn off Public Bot so only you can add it to a server. If Discord refuses, set Install Link to None on the Installation page first.
5. The window prints a link. Open it and add the bot to your server.

The first start downloads the speech tools. With an NVIDIA card that is about 1.3 GB more. The speech model downloads the first time you make a transcript.

## Use it

| Type in Discord | What happens |
| --- | --- |
| `/scrim start` | The bot joins your voice channel and posts Agree and Don't record me buttons |
| `/scrim map` | The map is over. The coach listens back and posts the debrief. Recording goes on. The Map over button does the same |
| `/scrim stop` | It leaves, writes the transcript and coaches the last map. You can watch every line land |
| `/scrim voice` | `on`: the coach speaks in voice after each map. `off`, the normal setting: it only speaks when someone presses Hear the coach |
| `/scrim name` | Saves your Overwatch name, so Fight Room matches you to the right player |
| `/scrim me` | Only you see the answer: your job, your count, and a file for [your player page](player.md) |
| `/scrim forget` | Deletes your voice and your lines from every saved scrim |

- Nobody is recorded until they press Agree. Pressing Don't record me later deletes what was recorded of you.
- Someone who joins late gets a message asking them to choose.
- The bot stops by itself when everyone has left for a minute, or after five hours.
- If the window closes during a scrim, open it again. The transcript is made from what was saved.

## The coach

After every map the bot posts a short debrief that the whole channel can read: one fight to copy, one to fix with the words to say next time, one job for each player and one for the team. The next map checks the same jobs. A job stays until it is a habit, seven times in the last ten chances.

- **It is silent while you play.** The bot is muted the whole time and only unmutes to play a debrief.
- **Hear the coach** plays the debrief in your voice channel, with short clips of the calls it talks about. Anyone in the channel can press it. Press it again to stop.
- With `/scrim voice on` it speaks by itself after a map, but only if the debrief is ready within four minutes and no new map or game log has started. Otherwise it waits for the button.
- After `/scrim stop` it comes back into the channel to play, then leaves.
- **With a ScrimTime log** it knows who died, who had ults and who won. **Without one** it works from the voices alone, and says "I heard" for everything it cannot check. It uses a log only when the voice clearly lines up with it.
- It looks back over the last ten maps on the same Discord server, so two teams on two servers do not mix.
- If you never type `/scrim map`, the whole recording is coached as one map.
- The debrief quotes players by name in the channel. If someone presses Don't record me or types `/scrim forget`, every debrief they were in is made again without them, and the message in Discord is changed. A teammate's line that says their name can still be quoted.

How long the debrief takes depends on the computer. With an NVIDIA card it has not been timed yet. Without one, a map can take longer than the break between maps.

If you added the bot before the coach existed, give it the Speak permission in your server settings.

## Watch it work

You can follow the bot in two places, from `/scrim start` until the transcript is done. [See the Live page with a made-up scrim](../live/).

| When | In Discord | On the Live page |
| --- | --- | --- |
| Recording | How long each player has talked, or that nothing was heard yet. Updated every 15 seconds | Each player's voice as it arrives, and who is talking now |
| Getting ready | The size of the speech model download, the first time only | The same, then who talked when |
| Writing | A bar and a line count for each player, the percentage and the time left. Updated every 5 seconds | Every line as it is written, with ults marked |
| Done | A new message, so you get a notification | A button to Fight Room |

- The Live page opens by itself on the computer running the bot. The window prints the link too. Set `OPEN_BROWSER=no` to stop pages from opening.
- The percentage is the share of the talking that is written down. The time left comes from how fast this computer has gone so far, so it shows once a tenth is done.
- If a player shows "nothing heard yet" or "sound is breaking up", fix that before you play on.
- The words themselves only appear in Discord if `POST_TRANSCRIPT` is on.
- The whole team is written from the start of the scrim, not one player at a time.
- If the window closes while it writes, open it again. It starts that transcript over and posts in the same channel.

## The game log

Fight Room needs the ScrimTime log as well as the transcript. On the PC that hosted or played the scrim, the bot finds it in `Documents\Overwatch\Workshop` and adds it. On a spare PC there is no log, so add the file yourself under Your scrim.

## Settings

Copy a line from `bot/.env.example` into `bot/.env`, then start the bot again.

| Setting | What it does | Normal value |
| --- | --- | --- |
| `HOME_NETWORK` | Lets another computer at home open Fight Room from a spare PC. The window prints the link. Windows asks once to let Node.js through the firewall | no |
| `POST_TRANSCRIPT` | Also posts the transcript file in the Discord channel, for teammates to add to Fight Room | no |
| `OPEN_BROWSER` | Opens the Live page and Fight Room by itself | yes |
| `KEEP_AUDIO_DAYS` | Deletes voice and spoken debriefs after this many days. Written ones stay | 14 |
| `COACH` | Coaches each map and posts the debrief | yes |
| `COACH_VOICE` | Which voice the coach has. Others: `am_fenrir`, `af_heart`, `bm_george`, `bf_emma` | am_michael |
| `LOG_FOLDER` | Where the Workshop logs are, if not in Documents | found by itself |
| `MODEL` | Speech model | large-v3-turbo with an NVIDIA card, small without |
| `TEAM_WORDS` | Nicknames and words your team uses | empty |

## Where things are kept

Recordings and transcripts are in `bot/data` on the computer running the bot. They are never put on the website or on GitHub. Fight Room opens from that computer with a private link, so do not post the link. Voice still travels through Discord, as in any call.

Tell everyone who might be heard that a recording bot is there. The rules on recording people differ by place. Read the [privacy model](privacy.md) first.

## How it works

- Discord encrypts every voice call from end to end. `@discordjs/voice` 0.19.2 takes part in that encryption through `@snazzah/davey`. The versions are fixed in `bot/package-lock.json`.
- Each player gets one Ogg file. The gaps are filled with silence, so second 90 of the file is second 90 of the recording.
- A piece of voice that arrives still locked is dropped and counted. The count is `lost` in the `session.json` file of that scrim. A handful is normal.
- `tools/transcribe.py` turns the files into text after each map and after the scrim, at low priority. Each map is written once, then joined.
- `site/coach/coach.js` makes the debrief with fixed rules and no AI service. `tools/speak.py` reads it out with a voice that runs on this computer.
- While it writes, `transcribe.py` reports each step, and `bot/progress.mjs` passes that on to Discord and the Live page.

## The soak test that decides the capture path

Start with ten minutes and two people. Then run this once with the whole team before you rely on it.

1. Five players who agreed, in a normal voice channel for 60 minutes. Two leave and come back.
2. One player reads a numbered list at a steady pace, so missing numbers show up as gaps.
3. After `/scrim stop`, listen to that player's file in `bot/data/sessions` and compare it with the transcript.

| Check | Pass |
| --- | --- |
| The bot stays connected | No unplanned stop in 60 minutes |
| `lost` in `session.json` | Under 2 percent of `packets` |
| Missing numbers | None |
| Someone presses Don't record me | Their file is gone at once |
| The Map over button in the middle | A debrief comes, and the recording has no gap there |
| Hear the coach | Everyone hears it from the first word, and the bot is muted again after |

These limits are proposals, not measured results.

## If it fails

Record with [Craig](https://github.com/CraigChat/craig) instead, download multi-track FLAC, and run `python tools/transcribe.py craig.zip`. Craig is a hosted service, so the audio leaves your computers.
