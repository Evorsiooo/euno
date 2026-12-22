# PR 126: compressor on DJ speech

Head be8d6dd1049d2c9ad804df463018cf0238c2fa82. Independent read-only review, 2026-12-22.

**Verdict: PASS with warnings.** The roadmap box "Audio check: permission, input choice, level meter with number and words, Speech or Music toggle, leveller and compressor" can be ticked. Merge once both E2E runs are green; they were still running when this was written.

## First round (head c46bf35): BLOCK, now fixed (VERIFIED)
1. The first "Go live" used built-in values: the voice now waits for the settings read. Tried in Chromium with a slow answer: switched off gives no compressor; custom values arrive on it.
2. Two sets of settings, one dead: the compressor uses the existing `voiceBed` group, now shown as "DJ voice", and the unused fields are removed. Saving 0.012 seconds works.

## Warnings
1. The button reads "Reset dj voice to defaults"; "DJ" should stay in capitals.
2. The 5 second wait limit is fixed in code (project rule: limits are admin settings).
3. Starting values are not tuned on a real voice; Safari not tried (UNKNOWN).

## Checked
- Compressor measured in the first round: quiet tones come out about 8 dB louder, loud ones quieter, nothing clips.
- Typecheck, lint, stylelint, database bundle check clean. Unit tests: 1333 passed, 1 skipped.
- Live, settings and layout browser tests (Chromium): 152 passed.
- Merges cleanly with main. No session links or reference-site name in the diff.

## Looked at
First round: Studio defaults, Audio check and Advanced at 320, 375 and 1280, light and dark. Now: the "DJ voice" group at 375 and 1280.
