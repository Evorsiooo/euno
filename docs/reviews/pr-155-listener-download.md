# PR 155: listeners skip Studio and Admin code

Head: 7ce9787c15cdf06ae0dff389d2ff8941f06d8adf
Verdict: BLOCK. One small fix.

## BLOCK
1. VERIFIED (Chromium): if the On air bar's file cannot be fetched, the whole site goes blank. Tried: signed-in browser, open Home, block `on-air-bar.tsx`, reload. The page is empty, with no player and no Reload button.
   - Why: `app/widgets/on-air/index.tsx` loads the bar with `lazy` inside `Suspense` only. The screens have `LaterPage` to catch a failed load; the bar has nothing.
   - Who: anyone signed in (listeners too) on a weak connection or right after an update, and a browser on Studio or Admin.
   - Fix: give the bar its own error boundary that leaves the rest of the page up, and test it.

## Warnings
1. VERIFIED (build and code): a listener who has an account and has signed in still downloads Studio code on public pages (`on-air-bar` and `cohostShow`, about 27 kB). The browser only remembers "signed in", not the role. Listener accounts exist. Fix: remember the role with that hint and load the bar for admins and DJs only.
2. VERIFIED (code): `LaterPage` shows "Check your connection" for any error inside a screen, including a bug.
3. INFERRED: on a failed load during a live show, pressing Reload restarts the page and drops the microphone until the DJ opens it again.

## Checked
- VERIFIED (build with source maps): the one file a visitor's page loads holds no Studio, upload or Admin screens. 537 kB, 172 kB compressed, as the PR says.
- VERIFIED: a screen whose file is blocked says "Could not load this page." with Reload.
- VERIFIED: Simple Mode fix, looked at on 320, 390, 768 and 1280. Scrolled on a phone, Mute sits beside "Live", 83 px or more from End broadcast. Tablet and desktop keep Mute on the card. No sideways scroll. Not compared with the reference page again.
- VERIFIED: 373 local Chromium tests (the affected Phase 4 files), typecheck, lint, unit tests 1390 passed and 1 skipped, merges cleanly, no forbidden names or links, author Evorsiooo, review copy matches.
- VERIFIED: CI unit, build and typecheck checks passed. E2E Chromium and WebKit were still running.

## Roadmap boxes
- "Simple Mode": CAN be ticked once this PR is merged. The one gap from PR 153 is closed.
- "Studio, upload, Admin code is loaded only when needed": not yet. Fix the BLOCK and warning 1 first. If signed-in listeners are meant not to count, say so on the line and it can be ticked after the BLOCK.
- "Studio commands" tick and the ADR 0001 wording match what the PR 153 review found.
