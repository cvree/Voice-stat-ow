# The coach

Many teams have no coach. This one listens to a scrim map, then says what to keep, what to fix and what each player does next. [See it work](../coach/) on a made-up scrim, then [set up the bot](discord-bot.md).

It is silent while you play. When the map ends it posts a short debrief in Discord. It can also say it out loud, with the players' own calls played back, if someone presses **Hear the coach** or the team turns the voice on.

## A fight call has four parts

| Part | Sounds like |
| --- | --- |
| What | "Overclock first, then kill Ana." |
| When | "When Rein swings, we go." |
| Where | "Hold high ground." |
| What if | "If they nano, we back out." |

Percentages are not on the list. Knowing that they have an ult, or are close to it, is enough. Most of a good call is where, when and what you are waiting for.

## One job each

Each player gets one job, with the words that would do it. The coach counts the chances you had and the times you did it, for example 3 of 8. The next map checks the same job. After 7 of the last 10 it is time for the next one. [Your player page](player.md) checks if you really improved.

| Job | A chance is | A hit is |
| --- | --- | --- |
| Say what you wait for, where you fight, plan B | A fight you made a plan for | Your plan had that part |
| Warn them 3 seconds early | A fight you started, or used your ult in | A warning came at least 3 seconds before |
| Answer when you are named | A plan with your name, hero or ult in it | You answered within 8 seconds |
| Ask when nobody calls it | A fight with no plan from a teammate | You asked, or made the call |
| Say your ult is up | A fight you had your ult for. Needs the game log | You said so before it |
| Sum up their ults | The end of a fight | You said what they used or still have |
| One useful line, one part of the plan | Every fight | You said one before it started |

Two people can both play well and have different numbers, because they had different chances. So nobody is ranked and there is no overall score.

## Fights you set up

This is the carry number. You said a plan at least 3 seconds early, a teammate answered it or acted on it, and the fight went your way. It means that happened in that order. It does not prove the call won the fight.

## With or without ScrimTime

With a log, deaths, ults and results come from the game. Without one, the coach works from the voices alone. It finds fights by the short, quick calls in them, and gives a result only when the team said one. Anything it is not sure of is shown as not heard.

On the made-up scrim it hears 8 of the 9 fights without the log, because two close together sound like one.

## How well does it read calls?

`tests/callouts.json` has 309 made-up lines, marked by hand before the reader saw them. On the 154 lines that were not used to tune it:

| Part | Right when it says so | Found, out of all there were |
| --- | --- | --- |
| What | 82% | 61% |
| When | 95% | 83% |
| Where | 89% | 96% |
| What if | 93% | 100% |

These lines and the rules came from the same author, so real comms will be harder. Mishearing makes it worse: in one test "start on Ana" was written as "start on honor". Every mark opens the line behind it, so you can check. It is not tested on a real scrim yet.

## What it does not do

- It never speaks, shows or hints at anything during a fight.
- It does not judge tone, mood or character.
- It does not use a language model. The same transcript always gives the same debrief.
- It does not send voices or transcripts to an online service.
