# Review: Voice settings page (Phase 4 settings screens, part 1)

Independent read-only review of PR 69 by the shared reviewer thread. First verdict: **BLOCK**; the items below were fixed in the same PR. A re-check by the reviewer is still to be recorded here.

Found and fixed:
1. **B1.** The PR moved `useGroup`, `result-notice` and `settings-page` to shared folders, but the Rotation page (added on main meanwhile) still used the old paths. Main was merged in, the three imports fixed, and typecheck and lint are clean.
2. **B2.** The roadmap line, the ux-spec 6.5 note and this review file were missing. Added.
3. **W2.** No unsaved-changes guard (the Rotation page has one). Added, with a browser test: it asks only while something is unsaved, and not after "Saved".

Accepted warning:
- **W1.** The save is two requests (limits, then the voice group). If the second fails, the limits stay saved while the page says "Could not save. Try again." Pressing Save again repeats both and is safe, because each request replaces its values. Not changed: one atomic request would need a new route, which is outside this task. Written in ux-spec 6.5.

VERIFIED: the page holds no range of its own except "whole minutes" and "1 to 100" (the server's own bounds decide); user-facing text is generic; fields the page does not show are sent back unchanged.
