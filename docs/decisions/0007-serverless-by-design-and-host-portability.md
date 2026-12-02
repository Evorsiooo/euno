# 0007. Serverless by Design & Multi-Host Portability

- **Status:** Accepted
- **Date:** 2026-12-02
- **Amended by:** [0014](0014-multi-host-design.md) (coordinator store decided, day-one hosts)
- **Amends:** [0003](0003-runtime-stack-platform-adapters-and-portability.md) (portability wording and the Cloudflare-first framing)

## Context

ADR 0003 and the README frame `euno` as "$0 on Cloudflare's free tier" that stays "portable to comparable hosts". That wording can be read as "Cloudflare only, others maybe". The project owner clarified the actual goal: `euno` must run on free tiers of Cloudflare **and other hosts**, without ever requiring a server.

Two research reports back this decision with sources and `VERIFIED` / `INFERRED` / `UNKNOWN` labels: `euno-hosting-requirements.md` and `free-tier-hosting-verification.md` (project files, researched 2026-12-02). They show that today only the Hono app and the S3-compatible storage path are host-neutral, while the entry file, coordinator, database and voice adapter are Cloudflare-specific. Nothing has been deployed off Cloudflare yet. Facts from those reports are not repeated here; this ADR records only the decision.

## Decision

1. **Serverless by design.** `euno` must never *require* an always-on server, VPS or background process. Auto-DJ, live studio, media management and public playback keep working on scale-to-zero hosts.
2. **Goal: free tier on Cloudflare and on other hosts.** Cloudflare remains the primary and best-supported target (one-click deploy, D1, R2, Durable Objects). It is not the only target.
3. **Always-on hosts are valid extra targets.** A host with a genuinely free tier that keeps a process running may be used. Always-on is allowed as an option; it is never a requirement.
4. **No fixed allow-list of hosts.** Any host that can run the standard build is a valid target. Each host is documented with one of two labels:
   - **Tested on:** someone ran the build there and the result is recorded.
   - **Should work:** expected to work from reading the host's docs, not yet tested.
   Nothing is labeled "tested on" without a recorded test.
5. **Minimal per-host code.** One shared app. Each host gets only a thin entry file and config. No per-host rewrites of routes, business logic or UI.
6. **Provider-specific work stays behind `platform/` contracts** (ADR 0003, decision 4), so adding a host means adding or configuring adapters, not changing `core/` or `app/`.

## Alternatives & Tradeoffs

- **Cloudflare only (rejected):** Simplest, but conflicts with the owner's goal and risks lock-in.
- **Official, fixed list of supported hosts (rejected):** The "tested on" / "should work" labels replace it. Which hosts to test first is an open question, see [`docs/open-questions.md`](../open-questions.md).
- **Requiring a server for some features (rejected):** Violates decision 1.

## Consequences & Verification

- Cloudflare-named items in the generic layers (entry file, quota metric names, `LocalCoordinator` defaults) are known coupling to remove over time; see ADR 0008 for quota naming.
- Off-Cloudflare operation needs a coordinator store, a database adapter and a voice adapter beyond what exists today. The coordinator store is decided in [ADR 0014](0014-multi-host-design.md): the app's own database.
- Each host claim must be backed by a recorded run before it is labeled "tested on".
- `README.md`, `AGENTS.md`, `docs/architecture.md` and `docs/roadmap.md` are updated in the same change as this ADR.
