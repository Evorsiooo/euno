# Open Questions

Items that are **not decided**. Do not treat anything here as a decision. When one is decided, record it in an ADR (`docs/decisions/`) and remove it from this list.

1. **Order of host tests beyond the first two.** Day-one targets (Cloudflare, then Node container) are decided in ADR 0003; the order for Cloud Run, Vercel, Netlify is not.
2. **Which Cloudflare voice product the first adapter uses** (raw SFU or RealtimeKit). Settled against Cloudflare's official docs when the adapter is rewritten ([ADR 0003](decisions/0003-runtime-stack-platform-adapters-and-portability.md)).
3. **Per-listener voice cap or opt-in voice.** Live voice usage grows with listeners. Decided: when free voice runs out, listeners keep music and the DJ is never cut (ADR 0003). Still undecided: whether to also cap listeners per show or make voice opt-in.
4. **Measured voice switch gap.** The switch is designed to be as seamless as possible (ADR 0003); the real gap with pre-warming is not measured and must not be called seamless until it is.
5. **Tab ownership fallback.** Ownership uses Web Locks ([ADR 0001](decisions/0001-core-broadcast-architecture.md)); what to do where Web Locks is unavailable (some in-app WebViews, support not verified) is not decided.
6. **Where adversarial review records live in the repository** (for example a `docs/reviews/` directory was proposed, not chosen). Related: ADR 0005.
7. **Removing the unused `users.email` column.** Docs now say there is no email feature ([ADR 0004](decisions/0004-control-plane-concurrency-and-auth.md)); the column and its unique index still exist in the schema and migration `0001`. A code and migration change is needed; not done here. Also undecided: the account-recovery flow without email.
8. **Voice usage metric and limit defaults.** Neutral metric names are required (ADR 0003); the specific names and any starting values are not set.
