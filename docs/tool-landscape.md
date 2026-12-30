# Tools in other games

What teams in other games and sports use, first checked on December 24, 2026 and again on December 30. Product claims are the vendors' own; none of these products was tested.

## Closest to this project

| Tool | Game | What it says it does | State |
| --- | --- | --- | --- |
| [ResoAI](https://reso-ai.com/) | Dota 2 | Records Discord and checks calls against the replay | Used with one coach's students; coming to the site |
| [Instick](https://instick.gg/) | Call of Duty | Silence, call quality, leadership, coordination | Live; lists Overwatch for 2027 |
| [Voddy](https://voddy.app/) | Any, built around four games including Overwatch | Synced POVs and a local transcript per player | Private alpha |
| [ScrimView](https://otpstats.com/scrimview) | Valorant | One voice track per player, synced to every POV | Invite only |
| [statsIQ](https://statsiq.net/) | Valorant | Records custom games, POVs and comms by round | Free to paid plans |
| [SABR](https://www.morat.ai/) | Valorant | Search across video, comms and game data | Custom price |
| [Stratbase](https://stratbase.app) | Counter-Strike 2 | Voice recordings synced to a 2D replay | Live |
| [Parsertime](https://docs.parsertime.app/docs/maps/match-story) | Overwatch | Scrim stats, heat maps, win chance for each map, fights lost from ahead, scouting. No voice feature listed | Live |

Sido was the starting point for this research. Its site is a [placeholder](https://sido.gg) until January 1, 2027 and lists no comms features. Its [published model](https://arxiv.org/pdf/2403.04873) for League of Legends credits a player for what they make possible for teammates and take away from opponents, and speaks in categories instead of exact scores.

In the pages read, only ResoAI says it checks calls against the game. None shows measured ult-tracking accuracy, or a spoken plan compared with what the team then did. That is the gap Fight Room is built for. Pro teams' private tools are not visible, so this is not a claim to be first.

## Ideas taken from pro sports

| Source | Idea | In Fight Room |
| --- | --- | --- |
| [NFL assignment grading](https://www.si.com/nfl/2014/03/06/nfl-offensive-linemen-grades) | Grade the job, not the result | Plan followed is separate from fight won |
| [Hudl Sportscode](https://www.hudl.com/blog/limitless-dashboard-functionality-with-hudl-sportscode) | Every number opens its clips | Fights open to the lines behind them |
| [Falcons practice mics](https://www.cbssports.com/nfl/news/falcons-take-micd-up-to-the-next-level-using-microphones-for-defensive-players-in-practices-to-improve-communication) | Hear who talks before the snap | Who said what before the first kill |
| [Debrief research](https://cebma.org/assets/Uploads/Tannenbaum-Cerasoli.pdf) | Teams that debrief well improve by about 25 percent on average | Three moments, one win, one habit |

## What the coach borrows

Checked on December 29, 2026.

| Source | What makes it strong | In [the coach](coach.md) |
| --- | --- | --- |
| [Sido's model](https://arxiv.org/pdf/2403.04873) | Credits what you make possible for others | Fights you set up, with the teammate who acted on it |
| [ResoAI](https://reso-ai.com/) | One task, checked on the next game | One job each, checked until it is a habit |
| [GB Wheelchair Rugby with Nacsport](https://www.analysispro.com/blog/great-britain-wheelchair-rugby-video-analysis-processes-with-nacsport) | Players clip their own evidence for their goals | Every job shows the line behind it |
| [Belgian hockey with Sportscode](https://www.hudl.com/blog/belgian-hockey-kbhb-hudl-sportscode) | Clips reach the bench during the match | The debrief is made between maps |
| [F1 debriefs at Williams](https://www.williamsf1.com/articles/79d125a9-4e21-448d-bdb6-96af3f0b093c/vowles-on-the-post-race-debrief) | Everyone reports, nobody is blamed | It ends with a question for the team |
| [NFL helmet radio](https://www.foxsports.com/stories/nfl/25-most-important-seconds-football-what-qbs-coaches-say-over-headset) | Goes quiet at 15 seconds on the play clock | Silent during play |
| [Airline cockpits](https://www.law.cornell.edu/cfr/text/14/121.542) | No side talk in critical moments | One voice when it starts |
| [Closed-loop calls in 84 League games](https://arxiv.org/html/2512.20116) | Pro teams answered calls more densely than amateurs | Did anyone answer? |

## What Fight Odds borrows

Checked on December 30, 2026.

| Source | What makes it strong | In [Fight Odds](odds.md) |
| --- | --- | --- |
| [HLTV's Round Swing](https://www.hltv.org/news/42763/finding-the-most-impactful-cs2-players) for Counter-Strike | A kill is worth what it did to the chance of winning | Each kill's swing, with what was said just before it |
| [SkillCorner's possession value](https://skillcorner.com/us/articles/introducing-skillcorners-expected-possession-value-epv) in football | Every second has a value, not only goals | Win chance drawn as the fight plays |
| [Parsertime's Match Story](https://docs.parsertime.app/docs/maps/match-story) | Finds the fights lost from ahead | Fights you let go, and how long until someone called reset |
| [TacticAI with Liverpool FC](https://pmc.ncbi.nlm.nih.gov/articles/PMC10951310) | Asks what would change the result | Get a kill, or lose one, and see the new odds |
| [Video training studies](https://pmc.ncbi.nlm.nih.gov/articles/PMC11467115) | Guess, then see what happened. 12 studies found it carried over to new tests | Guess it |

Parsertime's model reads the whole map and holds more detail. Fight Odds reads one fight, and joins it to the comms. The training studies were about reading a bowler or a pitcher, not a team fight, so nobody has shown yet that Guess it makes a team better.

## Left out on purpose

One combined rating, live coaching, and full player tracking. Sleep and heart rate are on the [player page](player.md) for the player and one coach they pick, and never enter a score. A [study of basketball's adjusted plus-minus](https://pmc.ncbi.nlm.nih.gov/articles/PMC7447047/) found that it does not separate a player from their teammates, with far more games than a scrim block has.

## What research says to be careful with

- Total talk time is only weakly linked to performance, while the quality of what is said matters more ([Marlow 2018](https://psychiatry.ucsd.edu/research/programs-centers/instep/tools-resource/Marlow-et-al.-2018_highlighted.pdf)). Talk time is shown and never marked good or bad.
- In [a study of 84 League of Legends games](https://arxiv.org/html/2512.20116), automatic labels for lines were right 57.6 percent of the time. That is why Fight Room shows the line behind each result and lets a coach remove it.
- No study was found that links a comms number to winning in Overwatch.
