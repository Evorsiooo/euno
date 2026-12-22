# PR 156: a voice provider switch or pause reaches the DJ and listeners sooner

Head: 7fe86e9377423620cd2bfc52fa0329983969c9fe
Verdict: PASS with warnings (merge once the two E2E checks are green)

## Checked
- VERIFIED: tsc, eslint and db bundle clean, unit tests 1397 passed and 1 skipped, the 25 local Chromium tests in the player bar and shortcuts files passed, merges cleanly, no forbidden names or links in the diff, author Evorsiooo, `docs/reviews/pr-154.md` is not in this head (copy it in when convenient).
- VERIFIED: CI unit, build and typecheck passed. E2E Chromium and WebKit were still running.
- VERIFIED (code): no screen or text change, so nothing to look at.

## Extra usage per heartbeat
- VERIFIED (code): the new `router.plan` reads settings and usage through caches (settings and usage both 30 seconds by default). Within the cache time it reads nothing from the database.
- INFERRED: at worst each running Worker instance reloads once per 30 seconds because of heartbeats (3 queries for usage, plus settings), not once per listener. That is small against the free limits. I did not measure it on a deployed Worker.

## Loops
- VERIFIED (code): no rejoin loop found. The DJ asks once per room for a switch. A listener asks again at most once per heartbeat, and a "paused" answer drops to the normal re-check.

## Warnings
1. VERIFIED (ran it): if the DJ's one switch request fails (network blip, server error), it is never tried again until the join is renewed (up to about 10 minutes with the shipped settings). `movedFrom` is set before the request succeeds. The DJ stays connected on the old provider, so this is the old behaviour, not a new break, but the "about a minute" line does not hold then. Fix: set `movedFrom` only once a join has answered, and add a test.
2. INFERRED: if a new listener (or a renewal) reaches the server before the DJ notices the switch point, that join moves the show first. Connected listeners now follow within their next heartbeat, so they can all be on the new provider before the DJ, and hear no voice for up to about 60 seconds. With many listeners this order is likely. One way to avoid it: let only the DJ's join move the show while a DJ is connected.
3. INFERRED: "within about a minute each" means listeners can be up to about 2 minutes behind the switch point (DJ re-check, then heartbeat). The roadmap line says "each", so it is correct as written.

## Roadmap box
The new ticked line is fair once CI is green. It already says it was not tried on a real provider. Fix warning 1 first if you want the line to hold when a request fails.
