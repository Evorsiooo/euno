# PR 165 review: button spacing test, limit labels, setup steps, contributor agreement

## Re-check: head `79981c6`: PASS (merge once CI is green)

The setup script now prints the CORS rule with `content-type` and `if-none-match` (VERIFIED by running it; not tried on a real bucket). Merges cleanly with main. CI unit and build passed; lint and E2E were still running. The upload bug below is still open on main and is being fixed apart from this PR.

---

## First review
Head `e34be9b60efa78d5fa7d833000e447fb4a94006a`. Read-only review.

## Verdict: BLOCK (one fix in the setup script)

**Step 5 of `npm run setup:cloudflare` is incomplete.** It says to allow GET and PUT from the site's address. The browser's upload sends a `Content-Type` header (and `If-None-Match` for voice pieces), so the CORS rule must also list them under `AllowedHeaders`, or R2 refuses the upload before it starts. VERIFIED in [Cloudflare's CORS page](https://developers.cloudflare.com/r2/buckets/cors/) ("include every header the client sends"); not tried on a real bucket. Fix: add "allowed headers: content-type, if-none-match" (best: print the JSON rule).

## Found on the way (not from this PR, but serious)

**Track and picture uploads are likely refused by a real R2 or S3 bucket.** VERIFIED in the code: the upload link signs `if-none-match: *` (`sigV4.ts`, set by `libraryUpload.ts` and `images.ts`), but `uploadApi.ts` and `entities/picture/picture.ts` send only `content-type`. A signed header that is not sent breaks the signature (INFERRED from how S3 signing works; no real bucket was tried). Voice recording does send it. Needs its own fix and a test.

## The rest is fine

- Spacing test: passes locally (97 layout tests, Chromium). It covers buttons side by side only, as the roadmap note says.
- The agreement text matches the recorded decision (keep copyright, FSL-1.1-MIT, no wider rights, bot later) and says it has had no lawyer.
- The `maxBytes` label is right (the link signs the exact length).
- tsc and eslint clean; merges cleanly with main; no banned names. CI was still running.

Unit tests: 1428 passed; 2 failed while browser tests ran beside them and both passed alone (load, INFERRED).
