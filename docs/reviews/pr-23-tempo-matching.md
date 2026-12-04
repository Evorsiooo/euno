# Review of PR 23: tempo matching design

Docs-only PR (ADR 0001 decision 9, open question 5, features, roadmap pointer). Reviewer: one fresh read-only reviewer, claims checked against the code.

## Round 1: PASS (0 BLOCK, 4 WARN), all addressed
- WARN, fixed: Firefox mute range had no link; MDN link added.
- WARN, fixed: "existing nudge limits stay" was wrong for a deck planned above 1.03; limits now apply around the planned rate (VERIFIED against `driftServo.ts` clamps).
- WARN, fixed: how a host without `preservesPitch` behaves; the timeline is shared, so the client ignores `tempoRatio` and the cue shift stays (INFERRED harmless).
- WARN, fixed: readability; plain-words summary added at the top of decision 9, "nudge" explained.
- NITs fixed: return-time consequence stated; background wake wording ("can wake as rarely as"). Left: SoundTouch and Rubber Band licences stay INFERRED (not checked); the planner does not yet compute `durationMs` from a rate function (design only).
- Facts checked and VERIFIED: ratio bounds, `expectedPosition` assuming rate 1, servo returning to 1 in the deadband, `set_deck_rate`, tier flags per tier, cross-references, roadmap unchanged.
