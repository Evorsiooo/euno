# Open Questions

This file holds only product questions for the user. To-dos and facts that a real run or deployment settles (marked UNKNOWN) go in the roadmap step that checks them; technical choices are decided and recorded in place in the ADR or roadmap.

When a question is answered, record the answer in the owning doc and remove it here. Numbers are not reused.

1. **Can people change their own password?** No route or screen for it exists, and no doc lists it. Today a signed-in person can only get a new password through an admin-issued reset code. Recommendation: add a "Change password" item to the account menu (one small route, Phase 4 step 1). Without it the screen plan ([ux-spec](ux-spec.md)) has Sign out only.
2. **Is the "Test broadcast" checklist step heard by the public?** Recommendation: yes. It is a real, short broadcast (simplest, and it tests the real path), and the Go live dialog says "Listeners will hear you." The alternative is a private test mode, which needs extra work in the studio and the player.
3. **A show that overlaps another one on the schedule: refuse to save, or save with a warning?** The plan assumes refuse, naming the clashing show (the engine already detects clashes). LibreTime warns about over- and under-filled shows ([dashboard](https://libretime.org/docs/user-manual/dashboard/)); we found no source for what it does with overlaps (UNKNOWN). Recommendation: refuse.
4. **Does Admin Library get a right-hand side panel** (like the FTN layout, a column of about 320 px next to the table from desktop width; what it would hold, such as progress, is INFERRED)? The build thread's preview has one (about 320 px, desktop width and up). The plan so far puts upload and `Prepare` progress in a panel opened by "Add tracks". Recommendation: no, add a side panel only when a screen needs one.
