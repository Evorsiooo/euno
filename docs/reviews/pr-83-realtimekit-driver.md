# Review: PR 83, Cloudflare RealtimeKit listener driver

Independent read-only review of head e05412d (2026-12-21).

**Verdict: PASS with warnings.** No blocking finding.

## Checks
- Typecheck passes. Driver, loader and firewall tests pass (13). Lint of the voice feature passes. Merges cleanly with main. VERIFIED
- CI: unit, build, lint green. E2E chromium and webkit were still running; wait for them before merging.
- Checked against the 2.2.0 package itself: `init` options, `roomLeft` states, the `joined` and `audioSubscribed` maps, and that a new audio track raises `audioUpdate`. A failed `join()` rejects. VERIFIED by reading
- Log upload off: with `logLevel: "off"` the library queues no log entry. VERIFIED by reading, not observed on the network. Its own audio player is only used with an experimental flag the driver does not set, so nothing plays twice.
- The lint exception covers only `@cloudflare/realtimekit`. No user-facing text, no session link, no FTN mention.

## Warnings
- **W1.** A code comment in the library says several meetings on one page are not properly supported. The client joins the new room before leaving the old one, so a room change within Cloudflare has two at once, and `leave()` runs a shared cleanup. Effect UNKNOWN: add it to the real-account checks.
- **W2.** If `roomLeft` (kicked, ended) arrives while `join()` is still running and `join()` then succeeds, the client ignores the callback and shows "live" on a dead room. Reject in `connect` when that happened. Also leave `next` if the driver was disconnected during `join()` (the current client does not do this). VERIFIED by reading; unlikely.
- **W3.** The roadmap still says "Not built (part B): the three provider drivers ... every join fails quietly". Update that sentence. The drivers are still not wired to the player (`useListenerVoice` defaults to none), so say that instead.
- **W4.** The driver comment lists "audio from recent speakers only in the default view mode" as VERIFIED. I did not find that in the docs pages I read; label it INFERRED. It does not matter with a few speakers.

## Notes
- The library chunk is about 680 kB minified, downloaded only on a RealtimeKit join (measured with esbuild; the app build does not include any driver yet).
- UNKNOWN until a real account: mic prompt, other statistics sent by the library, token expiry, iOS audio.

Sources: [participant events](https://developers.cloudflare.com/realtime/realtimekit/core/remote-participants/events/), [participants reference](https://developers.cloudflare.com/realtime/realtimekit/core/api-reference/rtkparticipants/index.md), package `@cloudflare/realtimekit` 2.2.0.
