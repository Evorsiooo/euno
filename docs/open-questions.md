# Open Questions

Items that are **not decided**. Do not treat anything here as a decision. When one is decided, record it in an ADR (`docs/decisions/`) and remove it from this list.

1. **Coordinator store off Cloudflare.** The `Coordinator` (leases, rate limits, counters) is a Durable Object on Cloudflare; `LocalCoordinator` is in-memory and not valid on multi-instance serverless hosts. Turso/libSQL was suggested; no store has been chosen. Related: [ADR 0007](decisions/0007-serverless-by-design-and-host-portability.md).
2. **Which voice provider(s) ship first**, and which Cloudflare product the Cloudflare adapter targets (raw SFU or RealtimeKit). Related: [ADR 0009](decisions/0009-multiple-voice-providers-and-auto-switching.md).
3. **Voice usage scales with listener count; what limits and budget apply.** ADR 0001 (decision 2 and the AFK prompt note) and `features.md` (Live Studio) say live voice reaches listeners over a voice service while music comes from storage/CDN, so each listener on a live show counts toward voice usage. The docs never state that consequence. Free limits differ by provider type (participant-minutes versus data volume, see `audit-core.md` and `audit-platform.md`), so this matters for provider choice. Undecided: the provider(s), any per-listener budget, and whether a listener cap or opt-in voice is needed.
4. **Official list of hosts to test first** (the "tested on" list). There is no fixed allow-list; this only decides the order of testing. Related: ADR 0007.
5. **Whether the Phase 2 "Complete" mark is revised** pending the audits (`audit-core.md`, `audit-platform.md`, `audit-docs.md`). Related: [ADR 0012](decisions/0012-verification-ci-and-honest-completion.md).
6. **Where adversarial review records live in the repository** (for example a `docs/reviews/` directory was proposed, not chosen). Related: ADR 0012.
7. **Removing the unused `users.email` column.** Docs now say there is no email feature ([ADR 0011](decisions/0011-no-email-feature.md)); the column and its unique index still exist in the schema and migration `0001`. A code and migration change is needed; not done here. Also undecided: the account-recovery flow without email.
8. **Voice usage metric and limit defaults.** Neutral metric names are required (ADR 0008); the specific names and any starting values are not set.
