# Verification

Checked on December 25, 2026 with Node.js 22 and Chromium.

- `npm run verify` builds the site and 18 documentation pages, checks local links, and runs 44 tests. All pass.
- Fight Room was opened with ten public ScrimTime sample logs, at phone and desktop size, with no page errors, sideways scrolling or missing values.
- Layouts were checked by eye from 360 pixels wide to 1920, and on a phone held sideways.
- Call It was played through at phone and desktop size without the video, and with stand-ins for the Twitch player and for speech recognition.

Not checked yet: the real Twitch player and real speech recognition in Call It, a real iPhone or Safari, a screen reader, the sounds by ear, and a real scrim with real recorded comms.
