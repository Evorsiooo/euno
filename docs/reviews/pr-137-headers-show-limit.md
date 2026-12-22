# PR 137: page security headers on both hosts, show limit

Head 058890f643cd14b4bdf0c2d5f8dac50e055ea389. Independent read-only review, 2026-12-22. No visual change.

**Verdict: PASS with warnings.** Merge once both E2E runs are green; they were still running when this was written.

## Checked
- Built and served locally (Cloudflare preview), VERIFIED: `/`, `/admin`, `/admin/schedule` send the three headers; `/embed` and `/embed?x=1` have no framing limit; `/embed/` and `/Embed` keep it.
- Node host: headers and "not sent twice" are tested.
- Typecheck, lint, database bundle check clean. Unit tests 1363 passed, 1 skipped. Embed and schedule browser tests (Chromium) 40 passed. Merges cleanly. No session links or reference-site name.

## Warnings
1. **The show limit can be passed.** VERIFIED by test: with a limit of 1, a finished show edited to a future date is saved although another show is already coming. Apply the limit to an edit that brings a finished show back.
2. Finished shows are now kept without any cap, and every schedule read loads them all. Admins create them, so growth is slow.
3. `/embed/` may be framed on the self-hosted server but not on Cloudflare.
