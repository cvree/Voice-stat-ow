# Voice Stat

Watch your Overwatch scrim fights back with the comms on screen. See who called the plan, whether it worked, and how well your team tracked ults.

**Live site: https://cvree.github.io/Voice-stat-ow/**

This repository is the website and Fight Room, the review tool that runs in your browser. The `bot/` folder has a free Discord bot that records your comms and writes the transcript on your own computer. No real team data, recordings, model weights or credentials are in it.

## Run it

Install [Node.js 24 LTS](https://nodejs.org/en/download), open a terminal in this folder, and run:

```bash
npm run dev
```

Open `http://127.0.0.1:4173`. No package installation, paid API, or build service is needed. After editing source files, stop the server with Ctrl+C and run the command again. This intentionally simple server does not hot-reload.

```bash
npm run verify
```

This builds the site, checks internal links and fragments, checks project-subpath compatibility and runtime-data exclusions, and tests demo/export behavior and documentation escaping.

## Fight Room

`site/room/` opens on a made-up scrim. Add a ScrimTime log and a comms transcript to use your own. Files are read in the browser and never uploaded.

| Part | What it shows |
| --- | --- |
| Watch | Each fight played back with ult charge, kills, comms and the fight plan |
| Ults | How many ult calls were right, and a game to beat your tracker |
| Team | Player cards, how often plans were followed, and fights to talk about |
| Your scrim | Add files, match speakers to players, set the timing |

The [Discord bot](docs/discord-bot.md) makes the transcript for you. Without it, `tools/transcribe.py` turns a Craig recording into one. Start with [the guide](docs/fight-room.md).

## What is here

| Item | Purpose |
| --- | --- |
| `site/` | Home page (`index.html`), styles and small page scripts |
| `site/coach/` | The coach: one debrief per map, one job per player |
| `site/player/` | One player's own page, and the coach's side of sharing |
| `site/eyes/` | The webcam eye tracker and its dev tools |
| `site/ready/` | Sleep and heart, from a watch or a strap |
| `site/room/` | Fight Room |
| `site/odds/` | Fight Odds: win chance and team numbers, learned from Parsertime's open dataset |
| `site/automation/` | What the Discord bot does, and how to set it up |
| `site/live/` | Live transcript: every voice and line while the bot records and writes |
| `bot/` | Discord bot: records with consent, transcribes, opens Fight Room |
| `site/lab.html` | An older review demo with three made-up examples |
| `site/data.js` | Three explicitly fictional review scenarios; pure export/alignment functions |
| `docs/` | Markdown documentation, compiled into browsable HTML |
| `examples/` | Synthetic sample report, proposed review contract, JSON Schema |
| `scripts/` | Dependency-free build, local preview server, link checks, Markdown renderer |
| `tests/` | Node tests for evidence integrity, alignment, export, and safe rendering |
| `.github/workflows/pages.yml` | Verify pull requests; deploy verified `main` to Pages |
| `site.config.json` | Optional link settings for people who host a copy |
| `dist/` | Generated public site; ignored by Git; only this directory is deployed |

The review lab supports keyboard-operated scenario tabs, timeline inspection, comms/event filters, clock-offset exploration, per-scenario coach notes, interpretation selection, and Markdown download. Notes live in tab memory, with no persistence or server submission. It does not play audio, transcribe, or infer anything from an actual match.

## Current project status

The recovered `overwatch-comms-lab-starter.zip` identifies its analysis application as Overwatch Comms Lab v0.3.0. Source contains consent-gated Discord capture, whisper.cpp transcription, Workshop parsing, review generation, SQLite storage, a dashboard, exports, and an optional local model interface. Those are **source-present prototype features**, not capabilities validated by building this website. No RTX 5090 performance, live Discord reliability, accuracy, or coaching outcome is claimed.

Read the [feature evidence](docs/feature-status.md) and [provenance](docs/provenance.md). The earlier site’s broad “working now” claims have been replaced with explicit source/validation distinctions. Voice Stat - OW is an independent project with no third-party affiliation or endorsement.

## Publish

A push to `main` runs the checks and deploys to https://cvree.github.io/Voice-stat-ow/. See [deployment](docs/deployment.md).

## Field manual

- [The coach](docs/coach.md)
- [Your player page](docs/player.md)
- [Fight Room guide](docs/fight-room.md)
- [Fight Odds, and how good it is](docs/odds.md)
- [Getting started: website vs application](docs/getting-started.md)
- [Architecture and trust boundaries](docs/architecture.md)
- [Hardware, disk, and costs](docs/hardware.md)
- [Privacy, retention, and deletion limits](docs/privacy.md)
- [Consent-based pilot protocol](docs/pilot.md)
- [Milestones and acceptance criteria](docs/roadmap.md)
- [Synthetic demo and proposed data contract](docs/demo.md)
- [Contributing](docs/contributing.md)
- [Deployment, rollback, and maintenance](docs/deployment.md)

## Maintenance

Edit `site/` for the homepage, styles, and demo. Edit `docs/*.md` for the field manual. Run `npm run verify` before opening a pull request. No third-party scripts, cookies, analytics, or application endpoint are used. The Pages workflow deploys only the allowlisted build output, never the application or project root. GitHub itself still hosts requests and may retain service logs.

For manual browser verification, see [CONTRIBUTING.md](CONTRIBUTING.md). The site uses progressive enhancement: core information and all documentation work without JavaScript. 

## License and art

The code is MIT licensed. The hero and map pictures in `site/assets/art/` belong to Blizzard Entertainment. They are used in a fan project and are not covered by the MIT license. Barlow Condensed is under the [SIL Open Font License](site/assets/barlow-condensed-OFL.txt).

Voice Stat is not affiliated with Blizzard Entertainment.
