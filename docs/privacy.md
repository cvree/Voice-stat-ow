# Privacy and participant control

Voice Stat - OW’s intended use is voluntary post-scrim team learning. The public website does not record or transcribe. The separate starter’s privacy mechanisms need verification before handling real participants’ data.

## Public website

The review lab uses fictional fixtures. Coach notes and interpretations stay in JavaScript memory for that tab until reload or close. Export creates a file on the visitor’s device. Apart from [your page, Eyes and Ready](#your-page-eyes-and-ready), the site keeps nothing between visits. It uses no cookies, analytics, fonts loaded from other sites, microphone permissions, or application API. Avoid typing private team details into a public sample demonstration.

GitHub or another host still serves the pages and handles request metadata. Website code cannot promise that its hosting provider keeps no access logs.

## Your page, Eyes and Ready

These three pages keep a player's data in the browser's own storage, on that device. Nothing is uploaded, and Voice Stat has no server that could receive it.

- **What is kept:** counts and lines from the bot's file, eye results, and, if the player adds them, nights of sleep, resting heart rate, heart rate variability and heart rate.
- **Who sees it:** only the player. A player can choose one coach and what that coach may see. It goes in a locked file that only the coach's browser can open. Taking it back stops new files, and cannot erase what was already opened.
- **Webcam:** used only after the player presses the button. The picture is worked on inside the browser. During a map the film is written to private storage on the device, and it is deleted once the map is saved or thrown away. If the browser closes in the middle, the page offers the film again on the next visit.
- **Game film:** made only when the player ticks it. It stays on the device until they delete it.
- **Google Health (Fitbit, Pixel Watch):** when it is switched on, the page asks Google for read access to sleep and heart data only. The answer goes straight from Google to the player's browser. The sign-in is kept in memory for about an hour and is never stored. The data is never sold, never used for ads, and never used to choose a lineup.
- **Delete:** each page has a delete button, and the player page can delete everything. Google access can also be ended at [myaccount.google.com/connections](https://myaccount.google.com/connections).
- **Age:** sleep, heart and eye sharing are for players aged 18 or over.

Browser storage is not locked with a password. Anyone who uses the same computer account can open the page.

## Proposed recording practice

- Use one dedicated team channel and explain the purpose before joining it.
- State what is captured, where files live, who can access them, and the deletion schedule.
- Collect fresh explicit consent for each session. Presence in a server or scrim is not permission to record.
- Stop or pause whenever a participant lacks or revokes consent.
- Record only the participating team. Exclude unrelated conversations and opponent channels.
- Allow corrections and removal requests without using them as a negative player evaluation.
- Restrict access to the operator and agreed coach. Use device encryption and a protected login.

These are operating principles, not a certification that the prototype enforces them. Confirm recording requirements applicable to the participants and the institution before a pilot.

## Local-first has network exceptions

Discord carries the voice call over the internet. Software installation and model downloads also need network access. The intended transcription and deterministic review run locally after setup. The optional Ollama path is intended for a loopback-only model, but its configuration and data bundle require their own review.

The Call It page loads its video from Twitch when "Watch the broadcast" is on. "Say my plan out loud" is off until the visitor turns it on. It uses the browser's own speech recognition, and some browsers send that audio to their maker. Voice Stat never receives it. The Say it button on the Coach page works the same way and only listens after you press it.

## The coach

After a map the Discord bot posts a debrief in the channel, with players' names and lines they said. In voice it can replay short clips. The notice says so before anyone presses Agree. If someone leaves the recording or types `/scrim forget`, each debrief they were in is made again without them, and the Discord message is changed. Screenshots and downloads are outside its reach, and a teammate's line that says their name can stay.

The source’s model bundle removes some infrastructure identifiers, yet includes session details, names, notes, and evidence. It is not an anonymization guarantee. Keep it on the operator’s machine and inspect what is supplied before enabling it.

## Retention is not one deletion switch

The starter configures a default 14-day raw-audio expiry. Cleanup is application code, not an operating-system guarantee. If the app is stopped, the machine is off, a backup exists, or a file was exported, expiry alone cannot guarantee removal. Confirm cleanup runs and verify actual files are gone. Prefer shorter retention whenever practical.

The participant deletion command is scoped to the active session. Source revokes consent and removes participant audio and transcript rows, and requests report regeneration. Game logs remain. Mixed clips, older exports, temporary files, notes, backups, other sessions, and copies already shared may still contain identifying content. Do not promise complete erasure from that command alone.

## Removal checklist for an operator

1. Stop capture and confirm the recording indicator/state before changing data.
2. Identify the affected participant and all relevant sessions locally.
3. Use the supported participant-removal path and verify raw audio/transcript removal.
4. Regenerate or remove derived reports and mixed clips; inspect notes and copied Workshop logs.
5. Check temporary transcription work, downloaded exports, backups, and copies shared with coaches.
6. Record what was removed and any copies outside your control, without duplicating sensitive content in the record.

Test this process with a synthetic or volunteer session before relying on it for a roster. Complete derivative deletion and cross-session controls are a [roadmap gate](roadmap.md), not a completed product guarantee.

## Human boundaries

Do not infer emotion, personality, leadership quality, intent, effort, or player value from transcripts. Avoid automated public rankings or disciplinary conclusions. Missing context, transcription errors, and unclear timing can change the story. The useful output is a review question, checked by people who know the game and the team.
