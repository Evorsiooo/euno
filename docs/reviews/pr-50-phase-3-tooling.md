# Review: PR 50, Phase 3 part 1 (tooling, tokens, shared blocks)

Two independent read-only reviews by a fresh reviewer with no writer history, 2026-12-12. Spec given: AGENTS.md, ADR 0005, design guide, roadmap Phase 3.

## Review 1: FAIL (3 blockers, 7 warnings)

Checks that passed: typecheck, lint, styles, 702 tests, build; no raw colours, arbitrary values, palette classes or layout animation in `app/`; Worker bundle has no React and nothing outside `app/` imports it; contrast maths (oklch to linear sRGB, WCAG luminance) correct and cannot pass vacuously; touch sizes 44/48 px met by every block; Base UI usage matches its bundled docs; the changes to `.stylelintrc.json` and the firewall test weaken no rule.

Findings, all fixed in commit e87de00:
- BLOCK: slider thumb had no visible keyboard focus (the focusable input is visually hidden). Fixed with `has-focus-visible` outline classes.
- BLOCK: empty `app/` folders were claimed but not tracked by git. Fixed with `.gitkeep` files.
- BLOCK: README and `docs/architecture.md` still said Phase 3 had not started. Fixed.
- WARN: icon button padding conflict; tab focus ring clipped; tab gap under 8 px; switch thumb did not animate and was off-centre; loop animation times hardcoded (now `--motion-duration-loop-*` tokens); table cell wrapping (now `overflow-wrap: anywhere`); contrast claim too broad (softened, uncovered cases listed).

## Review 2: PASS

All ten items verified fixed against the built CSS and the code; no new BLOCK or WARN. typecheck, lint, styles and 702 tests pass; Worker bundle has no React.

## Known and left open (recorded, not blockers)

- `Field.Error` has no live-region role, so a late-added error is described but may not be announced (the showcase and keyboard task should test it with a screen reader).
- Chroma limit (0.16) is not enforced at run time (Phase 4 branding screen needs a guard).
- Hue sweep uses 10 degree steps.
- Visual checks were done by hand in Chromium only; WebKit and the stored geometry specs come with the showcase task. `light-dark()` support on old Safari is UNKNOWN until then.
- Local WebKit e2e could not run in the review environment; CI is the check.
