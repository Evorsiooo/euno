# Review: Phase 3 part 2, page frames and showcase (PR 52)

Independent read-only reviewer (a fresh agent with no chat history, given only the spec, the ADRs and the workspace). It ran the checks itself.

## First review: FAIL (1 BLOCK, 2 WARN, 4 NOTE)

**Ran (all VERIFIED by the reviewer):** typecheck, eslint, stylelint, `npm test` (710 passed, 1 skipped), `build`, `build:no-modules`, `deploy:dry-run` (Total Upload 440.49 KiB / gzip 100.71 KiB, the same as `main`); width check at 320, 375, 768 and 1280 px on 28 addresses (no overflow); one `h1` per page; `aria-current` on the current entry; no unnamed buttons or links; Tab order (skip link first); phone drawer focus in and back on Escape; slot node survives navigation between shells; the production build has no showcase code (checked in `dist/client`).

| # | Finding | Result |
|---|---|---|
| BLOCK 1 | The phone menu stayed open after choosing an entry. | Fixed: the Drawer takes `open` and `onOpenChange`; the frame closes it on navigation. Rechecked in Chromium: after tapping "Audio check" at 375 px no dialog is open and the address changed. |
| WARN 2 | Every page had the tab title "euno". | Fixed: the title is the page label plus the station name. |
| WARN 3 | Stale text in README, architecture, roadmap, ux-spec (sticky header, "not pushed to PR 50 yet") and the design guide (an old font size line). | Fixed in place. |
| NOTE 4 | Two `shell.account` slots existed while the drawer was open. | Fixed: rendered once, in the desktop menu. How the account menu shows in the phone Drawer is decided in Phase 4 step 1 (design guide section 11). |
| NOTE 5 | `/embed` has no `h1` and no `main`. | Kept on purpose, written in the design guide. |
| NOTE 6 | The Player bar slot exists only in the Public shell. | By design (ux-spec section 3.1); the Phase 4 step 3 controller must handle Public to Studio. |
| NOTE 7 | Geometry and keyboard specs and the WebKit run are not in this PR. | By design: the next Phase 3 task. The drawer-closes-on-navigation case is one the keyboard spec must include. |

Not run by the reviewer: mutation tests, the e2e suite, WebKit, a real phone. The author ran the Chromium e2e suite (8 passed) with a browser path workaround because the container lacks the pinned browser build; WebKit runs in CI.

## Re-review after the fixes

(See the second section below; filled in after the second independent run.)
