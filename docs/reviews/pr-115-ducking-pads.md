# PR 115 review: music gives way to the voice, pads for everyone

Head `cdf8d9743fa63fe48ac3a210cbca897332c7bba7`. Independent, read-only.

## Re-check at `0856231`: PASS

Pads pressed while a listener was away are no longer played on return (read the one commit; its new test passes). `tsc`, `eslint` and the 274 app tests are clean, and it merges cleanly with `main`. Two presses inside one 5 s look still sound together (small). PR 116 still conflicts in `playbackSession.ts`.

## Re-check at `9ff9094`: PASS with warnings

All four warnings and the older-answer, address-lookup and blocked-voice points are fixed. No blocker. CI E2E (Chromium and WebKit) was **still running**; merge only once both pass.

VERIFIED at this head:

- `tsc`, `eslint`, `db:bundle:check` clean; 1295 unit tests passed, 1 skipped; 88 live, player, embed and settings browser tests (Chromium) passed. Merges cleanly with `main`.
- In a real player with a stand-in voice track: the music drops to 0.25 under the voice and comes back when the voice is blocked; a pad starts and Pause stops it.

Remaining warning:

- **VERIFIED. Every missed pad now plays at once.** After a gap in the network (or a sleeping laptop) the next answer holds every pad among the last 20 commands, and all start together. Probe: 20 pads started in one look. Two presses inside one normal 5 s look also sound on top of each other. Fix: after a long gap, treat the next answer like a first look (play nothing old).

Small: the idle-pause and failed-player cases were checked by reading only. PR 116 still conflicts with this one in `playbackSession.ts`.

## First review (history)

### Verdict: PASS with warnings

No blocker. E2E (Chromium and WebKit) on CI was **still running** when this was written; merge only once both pass.

## Checked (VERIFIED, run at this head)

- `tsc`, `eslint`, `db:bundle:check` clean. Unit tests: 1295 passed, 1 skipped. No new migration.
- Live, player, embed and settings browser tests in Chromium: 88 passed.
- Merges cleanly with `main`.
- CI: typecheck, unit tests, build pass. E2E in progress.
- Ducking works in Chromium on a real WebRTC track (looped in one page, autoplay needing a tap): music to 0.25 while sound, back to 1 after.
- A player with voice paused receives a pad from the sync answer, fetches it and plays it.
- A sender cannot set the file address (`core/studio/protocol.ts`).
- Query cost (read in code): at most one extra library lookup per uncached sync, only while a pad is among the last `syncMaxCommands` (20) commands.
- No personal data, outside names or session links in commits or PR text.

## Warnings

1. **VERIFIED. Pause does not stop a pad.** A listener presses Pause during a jingle and it carries on to the end. Probe: 8 s jingle, Pause pressed, the source was not stopped. `DeckHost.playJingle` keeps no handle to the source. The same gain is copied once at the start, so Mute or a volume change during a jingle does nothing to it either (read in code). Fix: keep the sources, stop them on pause, and connect them through a node that follows the volume.
2. **VERIFIED. Only the newest pad per look is played.** Two presses inside one poll (5 s): the first is never heard. Probe: commands `a`, `b` in one answer gave `b` only. `newPad` returns one. Quick repeats on a pad panel are normal. Fix: return every new pad in order.
3. **VERIFIED (read in code). Pads play while the player is paused for idleness or has failed.** `playJingle` checks only `wantsPlay`, which stays true in both states. A listener who was auto-paused hears jingles out of silence. Fix: play only while music is actually playing.
4. **INFERRED, not tried on Safari. Ducking may never happen on iPhone or Safari.** `duck.ts` makes its own `AudioContext` from a timer, not from a tap. Safari usually keeps such a context suspended, and the code then leaves the music as it is. The player already has a context unlocked by the Play tap; measuring in that one is safer. The roadmap already says phones are UNKNOWN.

## Small points

- **VERIFIED.** A sync answer older than the previous one makes a pad play twice (`heard.seq` goes back). Probe gave `a, a`. Fix: keep the higher number within a session.
- **Read in code.** If the address lookup throws, the whole sync answers "unavailable", so queue changes wait too. Answering without addresses would be safer.
- **INFERRED.** Where the browser blocks the voice until a tap but lets the meter run, the music lowers under a voice the listener cannot hear. The ducker does not check `isAudioBlocked`.
- **Read in code.** A pad pressed during a network drop can play late once it returns. There is no age limit.
- **Note.** The embed now follows the show too, so each embed listener asks `/api/studio/sync` as often as a player listener (about 1 request per 5 s while live). It counts against the Workers Free daily requests.

## Roadmap boxes

- "Jingle pads chosen by the DJ, admin pad count, "Playing" with progress; settle whether a pad ducks the music": can be ticked.
- "Automatic ducking under the voice (F4)": can be ticked, with phones and Safari still UNKNOWN.

## Not checked

Real voice providers (Daily, LiveKit, Cloudflare), phones, Safari, WebKit locally.
