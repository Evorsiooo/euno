# Review: DJ studio controller (PR 94)

Head reviewed: 716cfb1. Base: main ff11425.

## Verdict: PASS with warnings

Merge once CI is green (it was still running).

## The two blockers are fixed

- **B1 (second tab ended the show):** fixed. VERIFIED with the real routes: the second tab says the show is live elsewhere, the first stays live.
- **B2 (voice after a takeover):** fixed. VERIFIED (code and new test): the voice show stores the lease epoch, and only the lease holder joins as DJ.

W1, W2 (for renew and commands), W3, W5 and W6 from the first review are also fixed.

## Warnings left

- **N1.** If "Go live" reaches the server but the answer is lost, the screen says the show is live elsewhere. No tab renews it, so it runs out by itself. Pressing again before then extends it. VERIFIED (read).
- **N2.** Getting and giving back the lease, and the sync read, still have no timeout, so a silent network can leave the screen on "starting". VERIFIED (read).
- **N3.** A second person cannot join voice at all until invitations are built (co-host). VERIFIED. No screen uses it yet.
- **N4.** The request timeouts can be fractions of a millisecond. Chromium accepts that; Node throws. Round them down. VERIFIED (Safari not checked).
- **W4.** One more coordinator request per listener join and heartbeat. Daily cost UNKNOWN.

## Step 4 roadmap boxes

Can be ticked:
- "Decide in the studio route whether `applyAtUtcMs` may go backwards" (already ticked in this head).
- "Voice ends when the studio lease ends". It is noticed at the next join or heartbeat, not the same instant.

Keep open:
- "Persistent studio controller": no screen uses it yet.
- "Studio commands sent and applied by browsers": only the sending side exists.

## Checks

- Typecheck and ESLint pass. Unit tests: 1187 passed, 1 skipped.
- CI: still running.
- No screens in this PR, so no layout check.

## First review (3503208): BLOCK

B1: "Go live" from a second tab released the shared lease and ended the show. B2: voice did not end after a takeover.
