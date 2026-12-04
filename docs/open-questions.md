# Open Questions

Items that are **not decided**. Do not treat anything here as a decision. When one is decided, record it in an ADR (`docs/decisions/`) and remove it from this list.

1. **Order of the host tests.** Decided: all host tests, including Docker and Fly, run after the whole site is built (roadmap, host-tests step). Not decided: the order of Docker, Fly, Cloud Run, Vercel and Netlify.
2. **Tab ownership fallback.** Ownership uses Web Locks ([ADR 0001](decisions/0001-core-broadcast-architecture.md)); what to do where Web Locks is unavailable (some in-app WebViews, support not verified) is not decided.
3. **Voice usage metric and limit defaults.** Neutral metric names are required (ADR 0003); the specific names and any starting values are not set.
4. **Behaviour of `performance.now()` while a page is suspended** on iOS and in in-app WebViews is not verified. The machine detects a long gap between runs and resyncs the clock, but how far the clock drifts before that is UNKNOWN. The WebKit seek-guard values are also carried over unverified; both need real-device checks. Decided 2026-12-04: a recorded real-WebKit run of the playback e2e specs is a Phase 2 exit-gate item ([roadmap](roadmap.md)); UNKNOWN today whether the playback specs on the `webkit` project (`playwright.config.ts`) test real audio behaviour, which that run must confirm.
