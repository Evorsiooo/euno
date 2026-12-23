# Review: PR 170 (screen timings, coordinator tidy, last retry), head 23be54f

**Verdict: PASS with notes (merge once CI is green).**

## Checked (VERIFIED)
- Merges cleanly with main (e4d9514). `tsc`, `eslint .`, stylelint, database bundle clean; vitest 1493 passed, 1 skipped. Author Evorsiooo; no banned names or session links. CI still running when written.
- Screen timings: one group, bounded on both sides, sent with the public settings; out-of-range values keep the seed (tested).
- Last retry: one slow try after the quick ones, off at 0 and when retries are off; `playback.lastRetryDelayMs` is in the settings; the give-up is logged to the console only.
- A failing actor key or limit lookup answers 503 (tested). One SHA-256 helper.

## Fix now or next
1. **Do not tick the two "every tuning number is an admin setting" boxes yet.** Still fixed in code: the voice recording retry count (`TRIES = 4`, `voiceRecording.ts`) and the 10 s before an upload shows time left (`ESTIMATE_AFTER_MS`, from the ux-spec). Everything the old box listed is done.
2. The new fields get automatic labels such as "Desk look (ms)", "Duck look (ms)", "Still meter (ms)". Give them plain labels in `advanced-settings/model/words.ts`.

## Notes
- **With PR 168:** conflicts in `station.ts` and `picture.ts`. Whoever merges second must also apply the screen timings to the answer kept from the last visit, or they sit at the seeds until the read returns.
- A listener now sees "reconnecting" for about a minute longer before the error and its retry button.

## Boxes
Coordinator line and the chaos/diagnostics line correctly stay open (batch cap; workerd project and chaos spec). The builder ticked none.

## Re-check at 709ba13 (chaos spec)
VERIFIED: the spec no longer sends its own events and still checks the resync; it and 34 player and playback tests pass in Chromium. It now covers the `online` signal only; tab wake is no longer exercised there. CI: unit, lint and build green, E2E running. Verdict unchanged: PASS with notes once E2E is green.

## Re-check at 29dcf92
**Verdict: PASS (merge once CI is green).** VERIFIED: both notes done (try count and estimate wait are bounded settings; plain labels); `npm run test:workerd` 3 passed; `tsc`, `eslint .` clean; vitest 1494 passed, 1 skipped; no banned names. The two "every tuning number" boxes may be ticked (what stays fixed is one-second countdown redraws). The workerd line may be ticked: all three parts are done.

## Merge
Both E2E jobs passed at 29dcf92 and PR 170 was merged.
