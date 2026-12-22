# Review: PR 104 (library preview, playlist hours, conversion, setup items)

Independent, read-only.

## Re-check at `cbbd74f`

**Verdict: PASS with warnings.** All four findings below are fixed. The "Convert" and "When it plays" boxes can be ticked, so all five boxes can.

- Fixed creation time: the same file gives the same bytes. 5.1 centre channel is kept. Closed playlists' tracks are not picked. Licence notice added.
- VERIFIED: typecheck, lint, DB bundle pass; 1236 unit tests pass (1 skipped); 4 conversion tests pass in Chromium.
- **Warning:** with an all-the-time playlist that is empty, no fallback, and only closed timed playlists holding tracks, nothing is scheduled (silence). VERIFIED with a temporary core test. An empty rotation playlist already stops the library being used, so this setup is narrow. Suggest: use the library when no all-the-time rotation playlist has tracks.
- CI at `cbbd74f`: unit, lint and build pass. E2E Chromium and WebKit were still running. Merge only once green.

## First review at `d25d5ed` (superseded)

Head `d25d5ed`. Independent, read-only.

**Verdict: BLOCK** (one issue, one-line fix).

### Block

1. **Adding the same WAV, FLAC, Ogg, Opus or WebM file twice stores it twice.** VERIFIED in Chromium with both encoders: converting one file twice gives 6 different bytes (the m4a creation time), so the content hash differs and the file is not skipped. This breaks the ticked box "Skip files already stored... a re-dropped folder resumes".
   - Fix: in `convert.ts`, before `output.start()`: `output.setMetadataTags({ creationTime: new Date(0) })`. VERIFIED with a temporary local edit (then reverted): identical bytes with both encoders.
   - Add a test that converts twice and compares.
   - A different browser may still encode different bytes (INFERRED).

### Warnings

2. **A playlist limited to certain hours can play outside them.** VERIFIED with a temporary core test: an all-the-time General playlist that is empty, plus a timed playlist that is closed and has the only tracks, plays the closed one. With no rule able to pick, the selector takes any candidate. A fallback with tracks prevents it. Suggest dropping closed playlists' tracks from the candidates.
3. **Surround files lose sound.** Only the first two channels are kept, so the centre channel is dropped. VERIFIED: a centre-only 5.1 test file became a silent track with no error. Rare for music. A proper downmix (render into a 2-channel `OfflineAudioContext`) fixes it.
4. **No third-party notice for the bundled encoder.** `@mediabunny/aac-encoder` ships an FFmpeg build (LGPL 2.1 or later) and is MPL-2.0. The app sends it to browsers, but I found no notice file in the repo. Add one with licence and source links. ADR 0002 names MPL-2.0 only.

### Roadmap boxes

| Box | Tick? |
|---|---|
| Checklist item: upload and prepare tracks | Yes |
| Checklist item: set a fallback playlist | Yes |
| "Preview" plays a track in the Library | Yes |
| Convert wav, flac, ogg, opus, webm... | After fix 1 |
| "When it plays": hour windows, days, date range | After fix 2 |

### Checked

- Typecheck, lint, DB bundle check: pass. Unit tests: 1235 passed, 1 skipped.
- Chromium: convert, library, preview, playlists, add-tracks and layout specs, 159 passed.
- Temporary probes: FLAC, Ogg, Opus, WebM and 5.1 WAV each uploaded as m4a. Tags kept.
- Screenshots of preview and "When it plays" (desktop and phone): fit, same look as the other admin pages.
- Merges cleanly with main at review time. PR 102 is still open and also has a migration `0015`: whichever merges second renumbers and reruns `db:bundle`.
- CI: unit, lint and build pass. **E2E Chromium and WebKit were still running.** WebKit conversion is UNKNOWN until they finish.
