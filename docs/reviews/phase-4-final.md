# Phase 4 final review (2026-12-23)

**Verdict: Phase 4 is not complete.** No ticked box that was checked was found unmet once the fixes below went in; how far each was checked is described below. Nine boxes in the [roadmap](../roadmap.md) are still open, and most need the owner, a real device, a real outside account or a DJ.

## How it was checked

- **On a running copy** (the Node host with a local stand-in for S3 storage, Chromium, a fake microphone): first-admin setup, the setup checklist, uploading eight tracks, a fallback playlist, the station name and logo, a new DJ account, a reset code, shows with a refused overlap and a deleted airing, Month and Day views, the public schedule on desktop and phone width, a listener pressing Play, a DJ going live and ending, the replay that followed, History, the audit log, the settings pages, a plan's limits and the leave-without-saving question.
- **In code:** the route builder and the access test over every signed-in route, a cross-site form post (refused), private addresses for added storage, the usage counters, the Auto-DJ reads, and fixed timing numbers left in the app.
- **Tests:** 1,575 unit and host tests on the starting code and 1,579 on the last code checked (one skipped each time), and CI with Chromium and WebKit on every merged change.
- **The last seven boxes** (appearance preview, lettering choices, dragging Home blocks, everything in the address, 200% text and focus, Auto-DJ refill cost, embed theme), after PR 187 merged (`417f5d4`): the address, text-size, embed and look browser tests passed in Chromium (112); on a running copy, filtered addresses reopened filtered, 14 screens had no sideways scroll at 200% text on phone and desktop width, and the embed showed nothing before its theme was known. The refill cost was checked in code only: the rows read stay bounded as long as most songs qualify.
- **Leaned on for the rest:** the earlier checks of the [library, studio and cleanup boxes](phase-4-finished-parts.md), of the [public and sign-in pages](phase-4-public-signin.md), and the pull request reviews stored in `docs/reviews` (none is stored there for PR 183 or 187). Not every ticked box was run by hand again.
- **Not checked:** a real phone, Safari, a screen reader, a real voice provider or storage service, a real Cloudflare deploy.

## Found and fixed (PR 189)

| Problem | Fix |
|---|---|
| The audit log said "Changed something" for a new or removed picture | It says which; a new kind of entry cannot be left without a sentence |
| The live queue used a browser feature that Safari 16.4, the oldest supported, does not have | Removed |
| Some studio requests had their own fixed 5 or 10 second limits | They use the station's request time limit |
| CI on `main` failed: two Node host tests ran past 5 seconds | 30 seconds for those tests, which apply every database change to a real file |
| Two docs said desk tracks are not in History, and that the Node host does not count usage | Corrected |

## Open boxes

| Box | What it waits for |
|---|---|
| Jingle Mode hides tracks from webhooks and play logs | Neither exists yet (Phase 5) |
| No flash of the wrong colour, theme or name on a first visit | The owner's choice: accept a short wait, or spend one server request on every page load |
| Co-host room | A real voice provider |
| Separated replay recording | Real devices and a real storage service |
| Studio patterns checked with a real DJ | A DJ |
| "Go live" held back until voice is ready | The owner's confirmation of leaving it pressable |
| Screen-reader pass | A real screen reader |
| Webhook retry, geo-blocking and transcoding choices | Recorded when that work starts |
| This review as the exit check | The boxes above |

## Questions and smaller points, not blocking

- A show that runs past midnight is listed on the next day too with the same "23:30 to 01:00", in the public phone list and the admin Month view. It reads as if it starts again that evening. Should the second day say "until 01:00"?
- The audit log shows a limits plan by its internal name (for example `cloudflare-workers-free`).
- The mutation tests take over two hours on `main` and are cancelled by each new merge that touches the tested code, so a finished run for the latest code is often missing. PR 191, open when this was written, addresses this.
