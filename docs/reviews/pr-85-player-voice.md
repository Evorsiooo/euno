# Review: PR 85, live voice in the player bar

Independent read-only review of head 02a8d6a (2026-12-21).

**Verdict: PASS with warnings.** No blocking finding. E2E chromium and webkit on CI were still running.

## Checks
- Typecheck and lint pass. App and architecture tests pass (199). Player bar browser tests pass locally on Chromium (17). Production build passes and the voice libraries load only on demand. Merges cleanly with main. VERIFIED
- Voice runs only while the listener wants playback; a user pause, the idle pause and a system pause all stop it. VERIFIED (code)
- User-facing text is plain and reveals nothing internal.

## Warnings
- **W1.** "Turn on voice" appears and disappears only when the bar redraws for another reason. It redraws each second while a track is current; with no current track the button may not show. Have the client report the blocked state, or redraw while voice is live. VERIFIED (code)
- **W2.** The blocked flag is not cleared when the blocked speaker leaves, so the button can stay and do nothing until a reconnect. VERIFIED (code)
- **W3.** Every playing listener asks `/api/voice/listen` about once a minute, also when no show is live. This counts against the free plan's daily requests (effect INFERRED). The roadmap suggested binding voice to "station is live"; keep that noted.
- **W4.** This makes the Daily driver reachable by listeners. The built Daily library contains a Sentry ingest address; whether it sends anything is UNKNOWN. The open check (W-B) must happen before a station enables Daily.
- **W5.** A Play press only unlocks voice already connected; voice arriving later needs the button. On iOS the volume slider may not change the voice. Both INFERRED, for the real-device checks.
- **W6.** Stale roadmap text: "nothing uses it yet", "(W-A) nothing calls ...", "Still open: wiring the voice volume ...", "the Live voice paused line (needs the voice hook)". Remove them.

## Notes
- No test covers the "Turn on voice" button or its layout at narrow width; post a screenshot of it.
