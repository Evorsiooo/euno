# Open Questions

This file holds only product questions for the user. To-dos and facts that a real run or deployment settles (marked UNKNOWN) go in the roadmap step that checks them; technical choices are decided and recorded in place in the ADR or roadmap.

When a question is answered, record the answer in the owning doc and remove it here. Numbers are not reused.

1. **LiveKit minutes.** LiveKit's free plan allows 100 people at once and also 5,000 participant-minutes a month (read in LiveKit's docs on 2026-12-11). Euno counts only the people at once for LiveKit, and ships no limit. Recommendation: also count LiveKit minutes and ship a 5,000-minute seed limit (switch at 80%), like Cloudflare and Daily, so the last backup cannot run out unnoticed. Details: [multi-host.md](architecture/multi-host.md), section 4.
