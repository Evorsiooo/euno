# 0013. Rewrite the Playback Machine & Redesign Audited Platform Pieces

- **Status:** Accepted
- **Date:** 2026-12-02
- **Amended by:** [0014](0014-multi-host-design.md) (missing-secret behaviour, composition root detail)
- **Amends:** the Phase 2 implementation described in [0003](0003-runtime-stack-platform-adapters-and-portability.md) and [0004](0004-control-plane-concurrency-and-auth.md)

## Context

Three independent audits of Phase 2 (`audit-core.md`, `audit-platform.md`, `audit-docs.md`, project files, 2026-12-02) report design-level problems, not only bugs, and give a verdict per part. The owner reviewed the verdicts and told the team to do them. Finding ids below refer to those reports; each carries its own `VERIFIED` / `INFERRED` / `UNKNOWN` label there. This ADR records the decisions, not the evidence.

## Decision

**`core/`**
1. **The playback machine in `core/playback/` is rewritten, not patched** (core D1 to D4). Direction from the audit: events plus explicit deadlines (the machine says when it needs to wake, instead of deciding only when a tick arrives); transitions scheduled in the command rather than started by a timer; state split so impossible states cannot be expressed; the machine keeps its own intent and timestamped observations instead of a copy of media-element state; every load command carries a generation id that results must echo, so stale results are ignored.
2. **Tab ownership uses the Web Locks API** for ownership, with `BroadcastChannel` only for the fade handoff message; the timer-based election code is removed (core D6). Fallback where Web Locks is unavailable (for example some in-app WebViews, support `UNKNOWN` in the audit) is **not decided**; see [`open-questions.md`](../open-questions.md).
3. **The studio protocol gets state snapshots and a target time** (core D8): a snapshot plus a delta stream, so a listener joining mid-show can start from current state, and commands that say when to apply them. Decided before Phase 4 builds on it.
4. **The unused mixer descriptor is dropped** (core D10). Small pure DSP helpers stay. The real audio graph is built in the app layer against actual WebAudio behaviour.

**`platform/` and `worker/`** (redesigned, not patched)
5. **Quota, limits and usage tracking** (platform D1): a metric registry that adapters declare, an admin-editable limits store per scope with enforcement on/off, a per-scope evaluator that answers for one metric or provider, and batched usage recording. Implements [ADR 0008](0008-usage-tracking-and-admin-configurable-limits.md).
6. **Voice contract** (platform D2, with B1): a provider-neutral contract with capabilities, a join descriptor (provider, client kind, endpoint, token, expiry), a router that picks a provider by priority and remaining budget, and a usage hook. Roles stay in `euno`. Implements [ADR 0009](0009-multiple-voice-providers-and-auto-switching.md).
7. **Composition root and config** (platform D3): one pure app factory taking services and a validated config object parsed once at start, plus a thin per-host entry that builds services from that host's bindings. Missing services fail at start, not on the first request. Implements [ADR 0007](0007-serverless-by-design-and-host-portability.md).
8. **Auth and roles model** (platform D5): principals carry permissions (scope strings) with a typed channel scope instead of a magic `"*"`, one permission-check helper for every route, and a user store contract. The existing crypto helpers stay. Login is username + password ([ADR 0011](0011-no-email-feature.md)).

## Alternatives & Tradeoffs

- **Patching the existing machine and contracts (rejected):** The audits trace most core timing bugs to the polling design, and most platform gaps to contract shape.
- **Not decided here:** the other audit design findings (for example `Database` contract and Drizzle, lease semantics, coordinator split, `ObjectStorage`, branded time types). They remain audit findings to be triaged, not decisions.

## Consequences & Verification

- Phase 2 is **in remediation** (see `docs/roadmap.md`). Existing Phase 2 code and tests for these parts are replaced, so their old passing results prove nothing about the new design.
- Each rewrite needs tests that exercise real behavior (real browsers for timing, official API contracts for providers) and a stored independent review ([ADR 0012](0012-verification-ci-and-honest-completion.md)).
- This PR changes docs only. No code is changed here.
