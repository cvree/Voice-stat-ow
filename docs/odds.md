# Fight Odds

[Fight Odds](../odds/) says how often a team wins a fight from where it stands: who it has lost, and who has an ult ready. It also puts your team's numbers next to real scrims.

## What it learned from

Parsertime shared its scrim data [openly](https://lux.dev/blog/dataset-release) on December 1, 2025, with every name replaced by a code. After removing maps that were uploaded twice, very short maps and maps without two full teams, 4,096 maps from 985 scrims are left, with 65,741 fights. Only totals are on this site.

A fight is kills no more than 15 seconds apart. The team that loses fewer players wins it. Draws are left out. Holding the point is not counted, so a won fight here is not always a won objective.

## How good it is

The odds were first made from four in five scrims and checked on the 197 left out. The odds on the page then learned from all of them. Most players in the 197 also play in other scrims, so this does not prove the odds for a very different group of teams.

| It said | They won |
| --- | --- |
| 3% | 3% |
| 14% | 14% |
| 25% | 28% |
| 35% | 36% |
| 44% | 44% |
| 52% | 52% |
| 65% | 64% |
| 76% | 72% |
| 86% | 86% |
| 97% | 97% |

What decides it is mostly who has died. Losing the first player leaves about 16 in 100. Two down leaves about 4 in 100. One extra ult before anyone dies is worth about 6 points.

Everyone lost in the fight counts, even a player who is already back. In long fights that is not the same as who is dead right now. Past five losses only the gap counts.

It does not know heroes, the map, health, positions or which ults are up. It is what happened to real teams, not a promise about yours. A kill that moves the odds is not always the reason a fight was lost.

## Your numbers next to theirs

Each number was tested in two ways on the 1,206 times a team played four or more maps in one scrim. Does it stay the same from map to map? And do teams that are good at it win more fights, and more maps, in the rest of the scrim? 0 means no link and 1 means a perfect one.

| Number | Stays the same | Goes with winning fights | Goes with winning maps |
| --- | --- | --- | --- |
| First kill | 0.37 | 0.41 | 0.25 |
| Finish it: won after the first kill | 0.27 | 0.34 | 0.18 |
| Trade: a kill back within 5 seconds | 0.28 | 0.34 | 0.2 |
| Ult to kill: a kill within 6 seconds of an ult | 0.32 | 0.34 | 0.2 |
| Come back: won after losing the first player | 0.27 | 0.33 | 0.2 |
| Get out: more deaths after being two down | 0.24 | -0.23 | -0.11 |
| Died with ult | 0.25 | 0.04 | 0.01 |
| Ults used in a won fight | 0.09 | 0.05 | 0.03 |

The last two are often called mistakes, but teams that did them less did not win more. They are kept apart on the page.

A link is not a cause. Both halves of a scrim were against the same team, and a better team is better at most of these. The lowest number also changes a lot: on one map and the next, the same one was lowest about as often as chance. So look for one that stays low over several scrims, and use [your player page](player.md) to prove a change.

The number in the circle is how many of 100 real teams you are ahead of. One or two maps are compared with single maps, three or more with whole scrims. Under five chances, no place is given.

## In Fight Room

[Fight Room](fight-room.md) draws the same win chance while a fight plays. After the fight it shows the kill that moved it most, what your team said in the 5 seconds before, when the fight was gone, and how long until someone called reset. Gone means two players down and never level again.

## Make it again

```bash
git clone https://github.com/luxdotdev/dataset
node tools/odds.mjs dataset/ptime-pscale-prod-anonymized-2025-12-01 > site/odds/model.js
```

The dataset is copyright 2025 lux.dev, under the MIT license.
