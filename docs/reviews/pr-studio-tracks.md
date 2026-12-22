# Review: studio track list (PR 95)

Head `793d208`. Base: main f603952. 2026-12-22.

## Verdict: PASS with warnings

Merge once CI is green (unit, lint and browser tests were still running).

## Checked and fine (VERIFIED, read and tests)
- `GET /api/studio/tracks` needs a sign-in and studio access to that channel. No sign-in gives 401; a listener or another channel's DJ gets 403.
- It returns only id, title, artist, length, cue points and the jingle flag. No file address or album. Never cached. Rate limit and search length are admin settings.
- The command route refuses `deck.load`, `autodj.queue` and `soundboard.trigger` for a missing track. These are the only commands that name a track.
- Error text is generic. No reference-site name or session link.
- Typecheck and ESLint pass. Unit tests: 1189 passed, 1 skipped.

## Warnings
- **N1.** Search and "next page" have no test on the new route. VERIFIED.
- **N2.** A track deleted after it was queued is still named in the running show. The browser must skip a track it cannot load. INFERRED.
- **N3.** `docs/roadmap.md` has a punctuation slip: "apply commands; The listener side".

## Step 4 roadmap boxes
- Tick: "A loaded track is checked to exist (RM step 4)".
- Keep open: "Queue" and "Jingle pads" (no screens yet).
