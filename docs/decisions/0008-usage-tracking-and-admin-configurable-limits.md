# 0008. Host-Independent Usage Tracking & Admin-Configurable Limits

- **Status:** Accepted
- **Date:** 2026-12-02
- **Amends:** [0003](0003-runtime-stack-platform-adapters-and-portability.md) decision 3 (quota circuit-breakers)

## Context

ADR 0003 asks for built-in quota visibility and circuit-breakers. The Phase 2 implementation names its metrics after Cloudflare products (`d1_reads`, `r2_class_a`, `do_requests`, `sfu_egress_bytes`) and ships Cloudflare free-tier numbers as built-in defaults (`CLOUDFLARE_FREE_TIER_QUOTA_LIMITS`). The audits (`audit-platform.md`, `audit-docs.md`) also report that nothing calls `recordUsage` yet, so every counter reads 0. The owner's requirement: `euno` must track its own usage of things like R2, D1, requests and voice, on any host, and the limits must not be hardcoded caps.

## Decision

1. **Usage tracking is a core platform feature.** `euno` tracks its own usage of storage, database, requests, voice and similar metered resources and shows it to the Admin.
2. **Host-independent.** Metrics use neutral names, not vendor product names, and work the same on every host. Per-host differences live in per-host limit tables or adapters, not in the generic contract.
3. **No hardcoded caps.** Limits are never fixed in code. Limits are **admin-configurable**. Built-in values may exist only as editable starting points, and must not be stated in docs as facts unless verified with a source.
4. **Admin can turn limits and auto-protection off.** An admin who chooses to spend money can disable limits and the automatic protections (circuit-breakers, automatic provider switching from ADR 0009). Turning them off is an explicit admin choice, not a default.
5. **Per-provider tracking** where several providers are pooled or switched (storage buckets, voice providers).

## Alternatives & Tradeoffs

- **Hardcoded Cloudflare free-tier limits (rejected):** Wrong on other hosts, goes stale when providers change plans, and blocks admins who pay.
- **Read provider analytics APIs only (not chosen as the base):** Differs per host. ADR 0003 already allows it as a later optional addition.

## Consequences & Verification

- Existing code that names Cloudflare products in the generic quota contract, or ships Cloudflare numbers as defaults, contradicts this ADR and must change. This PR does not change code.
- Counters must actually be incremented where cost occurs. Until they are, the docs must say "not wired" (see ADR 0012).
- Tests must cover: configured limits honored, limits off meaning no shedding, and counters written by real call sites.
- ADR 0003's free-tier figures are not covered by this ADR. See ADR 0012 on unverified numbers.
