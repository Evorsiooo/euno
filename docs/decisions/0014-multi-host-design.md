# 0014. Multi-Host Design: Thin Host Entries, Coordinator in the App Database, Self-Setup

- **Status:** Accepted (technical decisions; two product questions are listed in the design doc)
- **Date:** 2026-12-02
- **Amends:** [0003](0003-runtime-stack-platform-adapters-and-portability.md) (coordinator and cron wording), [0004](0004-control-plane-concurrency-and-auth.md) (secrets), [0007](0007-serverless-by-design-and-host-portability.md) (coordinator store, host list), [0013](0013-rewrite-playback-machine-and-redesign-platform-pieces.md) item 7 (missing-secret behaviour)

## Context

Euno must run on free tiers of Cloudflare and other hosts, never require an always-on server, keep per-host code thin and keep setup to the fewest accounts and steps. ADRs 0003, 0007, 0008 and 0009 state the goals but left the how scattered and one thing open (the coordinator store). The full design, with sources and VERIFIED / INFERRED / UNKNOWN labels, is [`docs/architecture/multi-host.md`](../architecture/multi-host.md). This ADR records the decisions only. Nothing has been deployed or tested off Cloudflare.

## Decision

1. **Host entries are thin.** One shared `createApp(services, config)`; each host has an entry that reads its settings, builds the five `platform/` services and calls it. Config is validated once at start.
2. **Day-one hosts.** To test first: Cloudflare Workers (D1, R2, Durable Object), then Node in a container (SQLite file), which also serves Fly, Oracle and home servers. Cloud Run, Vercel, Netlify, Render and others are "should work" until a recorded run exists (ADR 0007 labels).
3. **Coordinator store: the app's own database.** A new `SqlCoordinator` implements `Coordinator` with one conditional SQL statement per operation. Cloudflare keeps its Durable Object (separate write budget, no setup). Both must pass one shared contract test suite. A multi-process Node deployment must use libSQL/Turso, not a SQLite file. No separate coordinator service and no Turso-on-top-of-D1.
4. **Database: SQLite everywhere.** Adapters: D1, local SQLite file, and a new libSQL/Turso adapter that is the default where a host has no free SQLite (Cloud Run, Vercel, Netlify, Render). D1-over-REST, Vercel/Netlify Postgres are deferred (see design doc).
5. **Object storage: S3-compatible with endpoint and keys; default Cloudflare R2.** Local disk adapter stays for always-on hosts.
6. **Setup burden.** No manual migrations (the app migrates itself at start through `Database`; fallback is the documented wrangler command). `SESSION_SECRET` and `IP_HASH_SALT` become optional: generated once and persisted in the database when unset; an environment value overrides. One required value for everyone: a **setup code**, used once to create the first admin. No cron on any host: cleanup is lazy. A setup script per host prints the remaining manual steps.
7. **Voice.** Provider-neutral contract and a router in `platform/`. Order: Cloudflare first, Daily first backup, LiveKit Cloud second. Switching changes the join descriptor carried by polled studio state; mid-broadcast it is a short reconnect, not seamless; no switching back within a show; the DJ has priority over listeners when budget runs short. Which Cloudflare product the first adapter uses is decided when the adapter is rewritten, against official docs.
8. **Usage and limits.** Neutral metric names with provider and window; counters behind `Coordinator`, limits in the app database as admin settings with master off switches; batched counting; no limits shipped as facts, only cited, dated, editable presets offered at first-run setup.

## Alternatives & Tradeoffs

- **Turso as coordinator store (rejected):** adds an account and a failure point where none is needed.
- **Durable Object only, everywhere (impossible off Cloudflare); D1 coordinator on Cloudflare too (rejected):** spends the 100,000 rows-written-per-day free budget on rate-limit writes.
- **Postgres for non-Cloudflare hosts (rejected):** second dialect; Netlify's free database would be exhausted by polling (INFERRED).
- **Required `SESSION_SECRET` (rejected):** one more manual step. Tradeoff accepted: a database reader could forge sessions, but already holds the password hashes.
- **Cron for cleanup (rejected):** differs per host and Vercel Hobby allows once a day.

## Consequences & Verification

- Non-Cloudflare setups need up to 3 accounts (host, Turso, Cloudflare for R2 and voice); Cloudflare needs 1; an always-on host needs 0 to 1. This is stated, not hidden.
- Unknowns that block claims until tested: R2 card requirement, R2 public-access automation, D1 DDL at runtime and `RETURNING` on D1/libSQL, deploy-button behaviour, Vercel Hobby and Cloud Run terms.
- Required tests: the shared coordinator contract suite on all stores; migrations from empty on all databases; voice adapters against official API contracts; first-run setup with no secrets set.
- This PR changes docs only. Code follows in the order in the design doc, one task at a time, each with CI and an independent review (ADR 0012).
