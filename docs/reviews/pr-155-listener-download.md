# PR 155: listeners skip Studio and Admin code

Head: 29922199d83fbe580e8f917731a52e1fe66599a4
Verdict: PASS with warnings (merge once the two E2E checks are green)

## The earlier BLOCK (head 7ce9787) is fixed
- VERIFIED (Chromium): with the On air bar's file blocked, the page stays up with a line "Some controls could not load." and Reload. Looked at on Home 320 and 1280, Schedule 390, Replays 768 and Studio 390, light and dark. No sideways scroll. It matches the other bars. This is an error line only, so no reference page comparison.
- VERIFIED: a signed-in listener's browser fetches the bar once on the first load after sign-in, records the role, and does not fetch it on the next loads (Home, Schedule, Replays). The roadmap line says this.
- VERIFIED (code): co-host routes need `studio:control`, and the flag is cleared at sign-in and sign-out, so I found no DJ or admin who loses the bar.

## Warnings (unchanged, small)
1. VERIFIED (code): `LaterPage` shows "Check your connection" for any error inside a screen, including a bug.
2. INFERRED: on a failed load during a live show, pressing Reload restarts the page and drops the microphone until the DJ opens it again.

## Last commit (2992219), test helper only
- VERIFIED: only `e2e/uiHelpers.ts` changed: it now waits for loading skeletons before the account menu. 223 local Chromium tests (keyboard, layout, account menu, code split) passed, typecheck clean, merges cleanly. CI unit, build and typecheck passed; E2E Chromium and WebKit were still running, so the WebKit fix is not confirmed yet (UNKNOWN).
- INFERRED (not blocking): when a fetched screen reads the session again, a signed-out visitor's account slot may flash its placeholder for a moment.

## Checked at head c373487
- VERIFIED: typecheck and lint clean, unit tests 1390 passed and 1 skipped, 139 local Chromium tests (code split, sign-in, account menu, live, co-host) passed, merges cleanly, no forbidden names or links, author Evorsiooo, review copy of the first verdict matches.
- VERIFIED: CI unit, build and typecheck passed. E2E Chromium and WebKit were still running.

## Roadmap boxes
- "Simple Mode" tick (now on the line): fair once CI is green.
- "Studio, upload, Admin code is loaded only when needed": can be ticked once merged with green CI. Both gaps I named are closed (the one first load after sign-in is said on the line).
