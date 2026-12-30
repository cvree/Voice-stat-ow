# The Voice Stat - OW field manual

Voice Stat - OW explores a practical question: can a team review its communications alongside match events without sending recordings to a cloud AI service?

The public website makes that idea inspectable. The separate local analysis starter provides a prototype to evaluate. A real pilot must establish whether it is reliable, accurate, respectful of participants, and useful to a coach.

## Choose your starting point

| You want to… | Read |
| --- | --- |
| Try the website or locate the separate application | [Getting started](getting-started.md) |
| Review a scrim: plans, ult tracking and comms | [Fight Room](fight-room.md) |
| See how often a fight is won from here, and where your team stands | [Fight Odds](odds.md) |
| See your own progress, eyes and sleep | [Your player page](player.md) |
| See what teams in other games use | [Tools in other games](tool-landscape.md) |
| Understand what exists and what is unverified | [Feature status](feature-status.md) |
| Inspect components, storage, and clocks | [Architecture](architecture.md) |
| Estimate local hardware and operating costs | [Hardware and costs](hardware.md) |
| Understand consent, retention, and deletion | [Privacy model](privacy.md) |
| Record your comms and get the transcript for free | [Discord bot](discord-bot.md) |
| Set up hands-free transcription and measure it | [Automatic transcription](transcription.md) |
| Join voice to ScrimTime logs and Parsertime fights | [ScrimTime and Parsertime](parsertime.md) |
| See how comms are counted, and what is never scored | [Comms metrics](comms-metrics.md) |
| Run a small consenting test | [Pilot protocol](pilot.md) |
| Contribute toward a milestone | [Roadmap](roadmap.md) and [Contributing](contributing.md) |
| Publish and maintain the site | [Deployment](deployment.md) |

## Three separate things

**Website:** the public pages you are reading, a synthetic demo, and Fight Room, which reads files you choose inside your own browser tab. It uploads nothing. The [eye tracker](player.md) uses your webcam after you press its button, inside your browser.

**Analysis starter:** Overwatch Comms Lab v0.3.0, recovered from the earlier project archive. Source exists for a recorder, local transcription, parsing, a dashboard, and exports. This website build does not establish that those components work together on the target machine today.

**Future product:** verified synchronization, repeatable installation, team vocabulary correction, and coach-approved trends. These are milestones with acceptance criteria, not current features or release promises.

## Read claims at the right level

“Source present” means code was inspected. “Validated” requires a reproducible test in the intended environment. “Useful” requires coach feedback against real, consented evidence. No transcription accuracy, inference speed, win-rate improvement, or coaching time savings are asserted here.

The [sources and provenance page](provenance.md) records what informed the site and what remains unknown.
