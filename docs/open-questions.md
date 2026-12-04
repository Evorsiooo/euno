# Open Questions

Items that are **not decided**. Do not treat anything here as a decision. When one is decided, record it in an ADR (`docs/decisions/`) and remove it from this list.

1. **Order of host tests beyond the first two.** Day-one targets (Cloudflare, then a Node container, which covers Fly, Oracle and home servers) are decided in ADR 0003. Not decided: the order for testing Cloud Run, Vercel and Netlify.
2. **Per-listener voice cap or opt-in voice.** Live voice usage grows with listeners. Decided: when free voice runs out, listeners keep music and the DJ is never cut (ADR 0003). Still undecided: whether to also cap listeners per show or make voice opt-in.
3. **Measured voice switch gap.** The switch is designed to be as seamless as possible (ADR 0003); the real gap with pre-warming is not measured and must not be called seamless until it is.
4. **Tab ownership fallback.** Ownership uses Web Locks ([ADR 0001](decisions/0001-core-broadcast-architecture.md)); what to do where Web Locks is unavailable (some in-app WebViews, support not verified) is not decided.
5. **Account recovery without email.** `users.email` is removed (ADR 0004). Still undecided: how a person who forgets their password recovers their account (today: an admin action; the flow is not designed).
6. **Voice usage metric and limit defaults.** Neutral metric names are required (ADR 0003); the specific names and any starting values are not set.
7. **Beatmatch execution.** The server-side planner computes a tempo ratio and beat-phase offset, but the playback machine only fades and aligns cues. Not decided: how and where the tempo change runs on listener devices (the tier ladder already says which tiers allow it).
8. **Behaviour of `performance.now()` while a page is suspended** on iOS and in in-app WebViews is not verified. The machine detects a long gap between runs and resyncs the clock, but how far the clock drifts before that is UNKNOWN. The WebKit seek-guard values are also carried over unverified; both need real-device checks.
9. **Ending a signed-in session early.** The role and channels are signed into the session cookie (up to its lifetime). Changing a role, deleting a user or signing out does not end an existing cookie before it expires. Not decided: short lifetime with refresh, a revocation list, or re-reading the account from the database on sensitive routes (audit finding W9).
