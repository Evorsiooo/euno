# Review: PR 101, DJ microphone to live voice

Head `aff38d5`. 2026-12-22.

## Verdict: PASS with warnings

Merge once CI is green.

## Fixed (VERIFIED by probe)
- **B1:** one step runs at a time; a drop during a switch leaves nothing connected after "End broadcast".
- **B2:** an unreachable new provider costs no extra joins; a missing backup no longer costs a join every 60 s.
- **W1, W2:** the bar says "Mic live" only when voice is live; a failed move shows "Reconnecting voice".

## Warnings left
- While a switch is being prepared with no working backup, there are about 2 joins per renewal instead of 1 (13 in an hour; about 7 is normal), so minutes are counted double.
- A dropped room that cannot be rejoined is retried with the same join until it is nearly expired (about 9 minutes by default, longer if an admin raises the join life) before a new one is asked for. Voice shows "Reconnecting voice" meanwhile.
- A connect that never answers would stall renewal and retries; there is no time limit of our own on it (read from the code; whether the libraries always time out is UNKNOWN).
- Roadmap: nothing else to change beyond the boxes.

## Provider calls
Match the installed type definitions (first review). Real provider accounts: UNKNOWN.

## Checks
- Typecheck and ESLint pass. Unit tests: 1214 passed, 1 skipped. `phase4-live` and `phase3-layout` specs: 112 passed (Chromium).
- Merges cleanly with main. CI: browser tests (Chromium, WebKit) still running.

## Roadmap
- "On air bar ..." ticked: fine.
- "DJ voice client ..." **can be ticked**, with "not tried on real provider accounts". Note: the DJ side overlaps both rooms during a switch; fading is the listener's side and has its own box.

## First review (23f29b8): BLOCK
B1: the microphone could keep being sent after the show ended. B2: voice minutes counted about 10 times over.
