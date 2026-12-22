# PR 125: add storage from the Storage page

Head af7ffdb3c69cf9bac059fcf307406c1d4041687e. Independent read-only review, 2026-12-22.

**Verdict: PASS.** Merge once both E2E runs are green; they were still running when this was written.

## First round (head d5d5850): BLOCK, now fixed (VERIFIED)
1. The main storage's settings sat under the added storages: they are inside "Main storage" now.
2. "How many more storages can be added": now "Most storages that can be added".
- Also fixed: after a session secret change, added storage keeps serving its public files and takes no new uploads until the key is typed again.

Warnings 2, 3 and 5 of the first round (read per address lookup, redirects and private addresses, number with no main storage) are an open roadmap box. The small removal-during-upload window (INFERRED) is not listed; admin only.

## Security (first round, unchanged)
Admin danger permission, rate limit and audit on all writes; key sealed, never sent back or logged; https only; address fields cannot change; removal refused while anything is stored there.

## Checked
- Typecheck, lint, stylelint, database bundle check clean. Unit tests: 1337 passed, 1 skipped.
- Storage, settings, layout and keyboard browser tests (Chromium): 207 passed including my temporary probes.
- Merges cleanly with main. No session links or reference-site name in the diff.
- Not tried against a real storage account (UNKNOWN).

## Looked at
The page with a main and two added storages at 320, 375, 768 and 1280, light and dark. Each form is inside its own block; nothing overflows.
