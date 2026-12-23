# Open Questions

This file holds only product questions for the user. To-dos and facts that a real run or deployment settles (marked UNKNOWN) go in the roadmap step that checks them; technical choices are decided and recorded in place in the ADR or roadmap.

When a question is answered, record the answer in the owning doc and remove it here. Numbers are not reused.

## 1. Should listeners get sound controls or effects of their own?

The docs promise "live EQ/FX" for listeners at full quality. Listeners already hear the DJ Desk's EQ, and the studio has no effects to copy. **Recommended:** drop "live EQ/FX" as a separate promise; add a listener bass and treble control only if you want one. The other choice is to build that control now.
