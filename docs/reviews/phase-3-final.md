# Review: all of Phase 3 (final, independent)

Reviewer: a fresh session that built none of Phase 3. Read-only on the code; the only change it made is this file, the roadmap status and a wording fix in `docs/ux-spec.md`. Checked against `main` at `8b6b4dd` (fresh checkout, `npm ci`), 2026-12-12.

## Verdict: PASS (0 BLOCK, 4 WARN, 5 NOTE)

## What was run (all VERIFIED, by this reviewer)

| Command | Result |
|---|---|
| `npm run lint` | clean |
| `npm run lint:styles` | clean |
| `npm run typecheck` | clean |
| `npm test` | 710 passed, 1 skipped (77 files) |
| `npm run build` and `npm run build:no-modules` | both succeed |
| `npm run test:e2e` (Chromium and WebKit) | 344 passed, 0 failed |
| CI on `main` for `8b6b4dd` (GitHub API) | success: typecheck/lint/styles, unit, build + no-modules + deploy dry-run, E2E Chromium, E2E WebKit |
| Mutation run on `main` | last run for a commit that touches its paths (`core/**`, `tests/**`, ...) is `9138eb2`: success. `8b6b4dd` touches none of those paths, so no new run was due. The run on `7e021c9` was cancelled by the next push; `9138eb2` covers its changes. |

## Deliverables against the roadmap (VERIFIED unless noted)

- **Screen spec:** `docs/ux-spec.md` exists; Public, Studio, Admin only. `tests/app/navigation.test.ts` checks the menus against it.
- **Tokens:** `app/styles/tokens.css` and `app/styles/station.tokens.css` (hue 150, chroma 0.165) exist.
- **Shared blocks:** every exported block in `app/shared/ui/` is used in the showcase (the one apparent exception, `TooltipProvider`, is a wrapper used in `app/App.tsx`).
- **Closed registry:** `app/navigation/registry.ts` (menus, caps, frame and module slots); 6 tests.
- **Iframe shell:** `app/shells/embed-shell.tsx`, an empty frame; covered by the layout specs.
- **Three empty frames** with empty controller slots (`app/shells/slot.tsx`); slots take no space (tested).
- **Showcase not in production:** `dist/` contains no "showcase" string after `npm run build`; `app/App.tsx` loads it only when `import.meta.env.DEV` is true.
- **Exit gate:** showcase and frames pass geometry (320/375/768/1280, 3 and 60 characters) and keyboard checks in Chromium and WebKit: yes (344 passed).

## Trying to break the tests (each defect applied alone, then restored)

| Defect | Result |
|---|---|
| Regular button forced to 30 px (`button.tsx`) | 5 layout tests fail in Chromium |
| Focus ring removed (`outline: none` in `index.css`) | keyboard tests fail (Drawer and Confirm among them) |
| Section forced to 600 px wide (`section.tsx`) | fails in WebKit on the showcase at all four dark widths and more |
| Raw colour and arbitrary size in a `className` | ESLint error `euno/no-forbidden-classname` |
| Hex colour in a `.css` file | Stylelint error `color-no-hex` |

## Colour contrast (VERIFIED)

I wrote my own script (`oklch` to sRGB, rounded to 8 bits as a browser does, then the WCAG ratio), not reusing the test. All 90 required pairs (45 per theme) meet their minimum. Smallest margin: on-air text on its soft fill, light theme, 0.18 above 4.5. Accent fill against the page: 1.98:1 light, 8.80:1 dark (by design; the label names the button, ux-spec section 2). Label on accent: 8.15:1 in both themes.

## Raw values (VERIFIED)

`grep` for hex, `rgb(`, `hsl(`, `oklch(` and `[Npx]` outside the two token files: no hits in `app/`. No `style=` attribute exists in `app/`.

## Worker CPU limit and server behaviour (VERIFIED)

`git diff a526a56..main` (the commit before Phase 3 code) touches no file under `core/`, `worker/`, `hosts/`, `platform/`, `modules/`, `packages/`, `drizzle/` or `wrangler.jsonc`. I built both commits: `dist/euno/index.js` is byte-identical (451,058 bytes, `cmp` equal). The web assets are static files, not Worker code. No data fetching, audio, WebSocket or storage use exists in `app/` (`grep`).

## Docs (VERIFIED by reading and grep)

No mention of the reference site by name in any doc or code. No session link in any commit message. Commit `6de1ea2` has a `Co-authored-by: Claude <noreply@anthropic.com>` trailer, no link. Design-guide section 10 names other radio and DJ tools, but only as cited sources. Phase 4 items stayed in Phase 4 (roadmap step 3 and 4 text unchanged in scope).

## Findings

| # | Level | Finding | Evidence |
|---|---|---|---|
| 1 | WARN | The lint rule does not catch raw colours or sizes in an inline `style={{ ... }}`. A test file with `style={{ color: "#123456", width: 37 }}` passes ESLint. None exists today, so nothing is broken, but the "tokens only" rule has a gap for Phase 4. VERIFIED. | `npx eslint` on a throwaway file, exit 0 |
| 2 | WARN | Focus ring contrast is not measured. The ring colour passes 3:1 on the three page surfaces, but on the dark accent fill (1.86:1) and with no offset it would not. The ring has a 2 px offset, so it normally sits on the page. Already listed as not covered by PR 53. VERIFIED (number); real effect UNKNOWN. | own script |
| 3 | WARN | No real phone, real Safari, real screen reader or Firefox run. WebKit here is the Playwright build. UNKNOWN until run on devices. | roadmap |
| 4 | WARN | Spacing of 8 px between neighbouring controls and dark-theme overlays are not covered by the specs. | PR 53 review, roadmap |
| 5 | NOTE | `docs/ux-spec.md` section 2 had first-person wording ("my own conversion", "the build thread's tokens") and a contrast figure (8.19:1) that differed from the verified 8.15:1. Fixed in place in this change. VERIFIED. | `docs/ux-spec.md` |
| 6 | NOTE | Mutation testing covers `core/` and `defineRoute` only; `app/` is not mutation-tested. The deliberate-defect checks above and in PR 53 stand in for it. VERIFIED. | `.github/workflows` mutation paths |
| 7 | NOTE | PR bodies 49 to 53 end with a generic "Generated by Claude Code" link. It is not a session link. | `gh api` |
| 8 | NOTE | The showcase shows every colour token and every block; non-colour tokens (spacing, motion durations) appear through the blocks that use them, not as their own swatches. INFERRED from a class-name count. | `app/widgets/showcase/` |
| 9 | NOTE | The roadmap Progress line for Phase 3 is one very long paragraph. Kept as the single place for the list. | `docs/roadmap.md` |

## What stays open after Phase 3

Real-device and real-Safari checks, a real screen reader pass, Firefox, focus ring contrast measurement, 8 px spacing and dark overlay checks, an inline-style lint rule, and the real-DJ check of studio guidance (design guide). None blocks Phase 3; each is listed in the roadmap.
