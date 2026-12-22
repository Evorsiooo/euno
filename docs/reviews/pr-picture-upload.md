# Review: picture upload (show artwork, station logo)

Branch `claude/project-thread-jj0ti8`, diff c131f54..34174ed. 2026-12-22.

## Verdict: PASS with warnings

Before merging: merge main. It conflicts in `platform/contracts/index.ts`, `platform/settings/groups.ts`, `tests/worker/authzMatrix.test.ts` and `worker/app.ts`. Run CI after that (WebKit not run).

## Checked and fine
- **Who may change what:** show artwork needs `schedule:write`, the logo needs `admin:danger`, track covers need `library:write`, all with access to every channel. All three are admin only. VERIFIED (read, tests).
- **File checks:** png, jpeg, webp only, no SVG. Size and type are signed into the upload link; the server checks size and first bytes before showing it. VERIFIED (read, tests).
- **Deleting:** only keys under `images/` can be removed, so audio is never touched. A picture used twice is kept until the last use goes. VERIFIED (read, tests).
- **Migration 0014:** new table and index only; bundled. VERIFIED.
- Typecheck, ESLint, style lint pass. Unit tests: 1159 passed, 1 skipped. Station, logo and schedule browser specs: 40 passed (Chromium).

## Warnings
- **W1 (fix soon). A retry can fail.** The upload link refuses to overwrite a file. If the file got stored but the last step failed, or deleting an old file failed, choosing the same picture again fails: for a while in the first case, always in the second. Fix: treat "already exists" (412) from the upload as success and go on to attach; the server still checks size and type. INFERRED (read; not tried on real storage).
- **W2. Migration number.** The unmerged Library leftovers branch also uses 0014. Whoever merges second renumbers. INFERRED (from the roadmap note).
- **W3.** Deleting a track does not remove its cover. No screen sets track covers yet. VERIFIED (read).
- **W4.** The server does not check that the file really has the announced hash. Only admins can upload, so the risk is small. VERIFIED (read).
- **W5.** `attach` deletes whatever pending upload id it is given when the picture is already stored, without checking whose it is. Admins only. VERIFIED (read).

## Roadmap
- "Station logo upload" and "Show form" are ticked. Fine.
- Keep open: "Cover art is extracted..." and "Deleting removes stored audio and artwork..." (W3).

## After the review
W1 and W5 fixed, main merged. W3 is done with track covers (next change). W2: the Library leftovers branch takes the next number when it lands. W4 left as it is.
