# Open Questions

Items that are **not decided**. Do not treat anything here as a decision. When one is decided, record it in an ADR (`docs/decisions/`) and remove it from this list.

1. **Order of the host tests.** Decided: all host tests, including Docker and Fly, run after the whole site is built (roadmap, host-tests step). Not decided: the order of Docker, Fly, Cloud Run, Vercel and Netlify.
2. **Measured voice switch gap.** The switch is designed to be as seamless as possible (ADR 0003); the real gap with pre-warming is not measured and must not be called seamless until it is.
3. **Tab ownership fallback.** Ownership uses Web Locks ([ADR 0001](decisions/0001-core-broadcast-architecture.md)); what to do where Web Locks is unavailable (some in-app WebViews, support not verified) is not decided.
4. **Voice usage metric and limit defaults.** Neutral metric names are required (ADR 0003); the specific names and any starting values are not set.
5. **Behaviour of `performance.now()` while a page is suspended** on iOS and in in-app WebViews is not verified. The machine detects a long gap between runs and resyncs the clock, but how far the clock drifts before that is UNKNOWN. The WebKit seek-guard values are also carried over unverified; both need real-device checks. Not decided: whether a recorded real-WebKit pass of the playback e2e specs becomes a gate, and in which phase. Under review; nothing is recorded as decided (the `webkit` project exists in `playwright.config.ts`; UNKNOWN today whether the playback specs there test real audio behaviour).
