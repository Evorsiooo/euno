# Review: sign-in, reset-code and first-admin screens (PR 55, Phase 4 step 1 part A)

Independent read-only review by a fresh reviewer with no earlier context. Verdict: **PASS WITH WARNINGS, no BLOCK.**

Run by the reviewer (VERIFIED): `tsc --noEmit`, `eslint app`, `vitest run tests/app`. Not run by the reviewer: the new Playwright spec (it may not add files to the repo). The author ran it: 37 pass in Chromium. WebKit is run by CI only.

| # | Level | Finding | Result |
|---|---|---|---|
| 1 | WARN | If the screen is left while an answer is being read, the success handler still ran | Fixed: an answer that arrives after the screen closed is ignored; new e2e test |
| 2 | WARN | "Have a reset code?" and "Back to sign in" were buttons, not links | Fixed: real links (new tab works); tests use the link role |
| 3 | WARN | After a reset the form is replaced and focus is lost | Fixed: "Go to sign in" takes focus |
| 4 | WARN | The role list was a hand copy of `UserRole` | Fixed: a full record, so a new role fails typecheck |
| 5 | WARN | ux-spec said setup lands on a checklist that does not exist yet | Fixed: spec says the checklist comes later in step 1 |
| 6 | WARN | Tests missed: the server's "invalid input" answer on reset and setup, error clearing on resubmit, password kept after a failure, long hint at 320 px | Fixed: new e2e tests |
| 7 | WARN | No request timeout: a hung request leaves "Signing in" until the person leaves | Accepted, recorded in the roadmap (no public client setting exists before sign-in; decided with the branding part) |
| 8 | WARN | Errors are not linked to a field (`aria-invalid`); an empty form still sends a request; no skip link on the plain layout; station name lacks the display font | Accepted for now: the error is announced as an alert and every field has a label; revisit with the branding part |
| 9 | WARN | Layout spec covers the empty form only, not pending or success states, long station name, zoom | Accepted: the station name is a fixed constant until branding exists; pending and success states are covered by flow tests |

Facts checked by the reviewer (VERIFIED): the client sends exactly the fields the routes accept; unknown user and wrong password give the same status and sentence; setup only answers "invalid input" after the code and the no-admin check pass, so the longer setup hint helps nobody probing without the code; no outside site is named in the diff.
