# Fight Room

Fight Room plays your scrim fights back with the comms on screen. It joins a ScrimTime log with a transcript of the team's comms and checks one against the other.

[Open Fight Room](../room/). It starts on a made-up scrim. Files you load are read in the browser tab and never uploaded.

## What each part shows

| Part | What you see |
| --- | --- |
| Watch | One fight at a time, played back, with your [win chance](odds.md) drawn as it goes. Both teams' ult charge, the kill feed, each line as it was said, the fight plan filling in, whether the plan was followed, and what decided it: the first death, damage taken and ults used |
| Ults | How many ult calls each tracker got right, a game where you guess the charge against them, every call they made, and the enemy ults nobody warned about |
| Team | A card for each player, the kills that cost you most and what was said before them, your numbers next to real scrims, who dies first and how often you win from there, who takes the damage, how many plans were called, followed and won, what the team talks about, and a few fights to talk over |
| Your scrim | Add your log and transcript, match speakers to players, and set the timing |

Tap any line or call to see what was said and why it was marked that way. If it was not a real call, take it out of the count.

## Use it on your own scrim

1. In Overwatch, turn on Gameplay, then Enable Workshop Inspector Log File. Host with ScrimTime (DKEEH) and switch on its damage and healing logging. Without those two, ready times can still be checked but percentages cannot.
2. Set up the free [Discord bot](discord-bot.md). Type `/scrim start`, and everyone who wants to be recorded presses Agree.
3. Type `/scrim stop`. The bot writes the transcript on your computer and opens it in Fight Room, with the game log if it is on the same PC.

No bot? Record with Craig, download multi-track FLAC and run the transcriber yourself. Craig is a hosted service, so the audio leaves your computers. Then drop the log and the `comms.json` it writes into Fight Room.

```bash
pip install -r tools/requirements.txt
python tools/transcribe.py craig-recording.zip
```

It also reads whisper.cpp, WhisperX and faster-whisper JSON, SRT and VTT, one file per player. Name each file after the player.

## How enemy ult charge is known

The log records the second each ult came up, was used and ended. It does not record the percentage in between. Fight Room rebuilds it: between one ult ending and the next one being ready, a player's damage, healing and passive charge are added up, and the share done at any second is the charge at that second. Both ends of every curve are fixed by the log.

| Label in the code | When | Used to grade a % call? |
| --- | --- | --- |
| rebuilt | The ult came up later and damage and healing were logged | Yes |
| time only | The ult came up later, no damage or healing rows | No |
| estimated | The ult never came up again on that map | No, drawn dotted |
| after a swap | Charge carried over from the old hero is not in the log | No |

The shape between the two ends has not been checked against a real scoreboard. Fight Room measures this on every scrim: players read their own percentage off the HUD, so whenever someone says "my nano is 80", the gap to the rebuilt value is shown as the chart check.

A test on Parsertime's April 2, 2026 sample log shows why unfinished curves are not graded. Predicting an ult's total cost from the same hero's other ults missed by 23 percent at the median, over 26 ults.

## What decided a fight

These come from the game log alone, so they show even without a transcript.

| Shown | Rule |
| --- | --- |
| First death | The first kill of the fight, with the damage and healing that player took in the 5 seconds before |
| Traded | The other team lost someone within 5 seconds of the first death |
| Damage taken | Every hit from 12 seconds before the first kill, the same look back Parsertime uses, to the last kill. Needs damage logging |
| Ults used | Ults started in that same stretch |
| Died with ult ready | The ult was up at the moment of death |
| Damage taken, whole map | The game's own running total, which is in every ScrimTime log |

On Parsertime's April 2, 2026 sample log the damage rows add up to the game's own damage taken stat for all ten players. Across its ten public logs, the team that lost the first player lost 122 of the 153 fights that had a winner. That shows the two go together. It does not show that the first death caused the loss.

The limits are kept in `FACTORS` in `site/room/factors.js`.

## What the results mean

| Result | Rule |
| --- | --- |
| Right, for a % call | Within 10 points |
| Close, for a % call | Within 20 points |
| Right, for "blade in 10" | Within 5 seconds; close is within 10 |
| Right, for "they have it" | The ult was up |
| Right, for "they used it" | Used in the last 45 seconds and not back up |
| Warned | Someone called the ult up, close, or 85% and over since the last fight |
| Plan called | A first target, an ult plan or a go signal before the first kill |
| Plan followed | At least 80 percent of the jobs that can be checked were done |
| Target call worked | That hero died within 8 seconds |
| Go call worked | We got the next kill within 10 seconds |
| Reset worked | Nobody else died in the next 12 seconds |

These limits are starting values, kept in `RULES` in `site/room/grade.js`. Agree on them with the coach and then leave them alone, so weeks can be compared.

"Worked" means it happened next. It does not mean the call caused it.

## What it cannot do yet

- It has not been run on a real recorded scrim. The log reader was run on Parsertime's ten public sample logs; the calls have only been tested on a made-up script.
- Calls are found with fixed word rules, in English. Sarcasm, nicknames and bad transcripts will be missed or misread. Every line can be marked "Not a real call", and team words can be added.
- It finds the voice offset by matching named heroes and ults with kills and ult uses. On the made-up scrim it lands within about two seconds. Check it before trusting any timing.
- There is no combined player score, and there should not be one.

## Credits

Log rules and the 15-second fight grouping follow [Parsertime](https://github.com/luxdotdev/parsertime) (MIT, copyright 2024 lux.dev). ScrimTime is by its own authors. Neither project is affiliated with this one.
