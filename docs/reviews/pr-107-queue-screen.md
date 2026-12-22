# Review: PR 107 (the queue on the Live page)

Head `b0bb45c`. Independent, read-only.

**Verdict: PASS with warnings.** Merge once E2E CI is green. Warning 1 is worth fixing first.

## Warnings

1. **A second quick change can be silently dropped.** Every edit gives the later items new ids. If the DJ presses Remove (or Up, Down, Play next, drag) again before the queue has been re-read, the command names an old id: nothing changes and the server still answers OK. VERIFIED with a temporary core test (second remove not applied). Easiest fix: disable the queue buttons while a change is in flight. Stable item ids would fix it fully.
2. **The failure message can be out of sight.** "That did not work. Try again." sits in the End broadcast section, below the queue, so with a long queue a failed Skip or Remove may show nothing on screen. INFERRED from `live-screen.tsx`.

## Against ux-spec 4.3 "Queue"

- Built: now playing with time left and intro or outro, next tracks, Skip, Add track (Library search), Play next per row, Up, Down, dragging, Skip without confirmation, empty text, load error with "Try again".
- Missing: Pause / Resume the music (the roadmap says so). The "Queue" box stays unticked: agreed.

## Checked

- `GET /api/studio/queue`: needs `studio:control` on that channel, never cached, rate limit is an admin setting. Tests cover 401 and 403.
- New move forms (top, onto another item): a target that is gone or already on air changes nothing.
- Screenshots retaken with the current head (desktop and phone, page and Add track panel): fit, same flat look as the other pages.
- Typecheck, lint, DB bundle check pass. 1265 unit tests pass (1 skipped). Live page browser tests pass in Chromium (37). Merges cleanly with main.
- CI: unit, lint, build pass. **E2E Chromium and WebKit still running.** Dragging on real touch devices: UNKNOWN.

## Afterwards

Both warnings fixed before merging: the queue buttons wait while a change is on its way, and a refused change is said in the Queue section.
