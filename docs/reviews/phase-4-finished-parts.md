# Phase 4 finished parts: item-by-item check (2026-12-23)

Scope: the library and playlists, the studio (live, DJ desk, replays) and the whole-app cleanup and accessibility boxes of the [roadmap](../roadmap.md). Accounts, setup, admin pages, Auto-DJ and schedule screens, player, embed and appearance were still being built and are **not** covered. This is not the Phase 4 exit gate.

## How it was checked

- The Node host with a local S3 stand-in, in Chromium with a fake microphone: eight tagged mp3 files and a playlist file uploaded through the screen, then playlists, going live, the DJ desk, ending, publishing and playing a replay. Screens were looked at on desktop and phone widths, and 19 routes at 320 px in the dark theme (no sideways scrolling, no unnamed controls, one heading and one main area each).
- Unit tests on the starting code: 1,543 passed, 1 skipped.
- Less visible promises (sweeping unused audio, write-once upload, settings behind timing numbers, request references, UI word scan) were read in the code.
- Not checked: a real phone, Safari, a screen reader, a real voice provider or storage service. Boxes that depend on those keep their current state.

## Found and fixed (PR 184)

| Problem | Fix |
|---|---|
| With a small library the Auto-DJ could play one song many times in a row | A track never follows itself while its playlist has another |
| The Library's Playlists column stayed empty after a playlist file was imported | The table is read again |
| Playlist editor search results had no cover art | Added |
| Jingle pads with no live voice said listeners hear them late and also as you press | The second line shows only when true |

## Boxes

No ticked box in scope was found unmet after these fixes, so none was unticked. The unticked ones in scope (Jingle Mode for webhooks and play logs, co-hosts and recording on a real provider, a real DJ check, Go live before voice is ready, 8 px spacing, screen reader) are still open.

## Left as they are

- Audio check shows the average level but judges the loudest moment, so it can read "-40 dB" and "too high" together.
- A DJ who opens the Studio in a second tab during their own show is offered "Join as co-host". Pressing Go live there says they are already live elsewhere.
- Replay track lists and History show no cover art: their answers carry none.
