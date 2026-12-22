# Review: PR 102, Limits and usage, History and Storage pages

Head `266a1ca`. 2026-12-22.

## Verdict: BLOCK (one small fix)

## Blocker
- **B1. A roadmap box is ticked but part of it is missing.** "Limits and usage page: storage, database, requests, voice against limits" (also UX6.7). The page shows requests, database rows and voice, but **no storage**: nothing registers storage as a counted number. VERIFIED (read the registered usage sources). Fix: show storage used against its cap on the page, or untick the box and say what is missing.

## Warnings (W1 is worth fixing in this PR)
- **W1. "Warn at" is wrong for voice.** For a voice row, that number moves the show to the backup provider, when "Skip extra work when usage is high" is on. The page says only uploads and voice stop at their limit and the other numbers only warn, and the Voice page calls it the switch point. Nothing says that the switch also turns voice switching on or off. VERIFIED (read `platform/adapters/voice/usageBinding.ts`).
- **W2.** History only gets entries while someone is using the station (the Auto-DJ timeline is filled on request), so quiet hours are missing. Tracks are noted up to 15 minutes ahead, so one deleted before it airs still shows. Read from the code.
- **W3.** Live DJ plays are not recorded. The docs say so; the "Play history is recorded" box should carry the same note.
- **W4.** "Test connection" checks from the server only. It can say "Connected" while browser uploads fail (bucket CORS rule).
- **W5.** "Use these limits" drops unsaved edits on the page without saying so.
- **W6.** Number boxes on Limits give no allowed range.

## Checked, fine
- New routes: admins only, rate limited, no addresses or keys sent out.
- Migration 0015 is bundled; `db:bundle:check` passes.
- A failed history write never stops the music.
- Screens at 1280, 768 (dark) and 375: same layouts as the other admin pages, no sideways scrolling.

## Checks
- Typecheck and ESLint pass. Unit tests: 1213 passed, 1 skipped. New page, layout and settings specs: 136 passed (Chromium).
- Merges cleanly with main. CI: browser tests (Chromium, WebKit) still running.

## Roadmap
- "Limits and usage page": not yet (B1).
- "History screen", "Play history is recorded" (with the W3 note), "Storage page", "choose limits": can be ticked.

## After the review
- B1 fixed: the Limits page shows storage used against its cap (read only; the cap is changed on the Storage page).
- W1 fixed: a voice row says "Move to backup at", and the switch and page text say what it does.
- W2 and W3: noted in the UX spec and roadmap.
- W5 fixed: the plan dialog says unsaved changes are lost.
- W6: the page says to use whole numbers.
- W4 left open: the connection test checks from the server only.
