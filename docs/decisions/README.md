# Architecture Decision Records (ADRs)

Significant technical choices—runtime, framework, styling system, database, audio transport/codecs, and storage layout—must be recorded here before implementation relies on them.

## Foundation Roadmap & Index

The first five foundational decisions below were locked before repository scaffolding or feature planning began; later decisions are appended as needed:

- [0001. Core Broadcast & Studio Architecture](0001-core-broadcast-architecture.md) — **Accepted** (2026-11-29)
- [0002. Zero-VPS Media Ingest, Codecs & Storage Pipeline](0002-zero-vps-media-ingest-pipeline.md) — **Accepted** (2026-11-29)
- [0003. Runtime Stack, Platform Adapters & Free-Tier Portability](0003-runtime-stack-platform-adapters-and-portability.md) — **Accepted** (2026-11-29)
- [0004. Control Plane, Concurrency, Auth & Abuse Protection](0004-control-plane-concurrency-and-auth.md) — **Accepted** (2026-11-29)
- [0005. UI Architecture, UX Process, Mechanical Locks & Modules](0005-ui-architecture-ux-process-and-modules.md) — **Accepted** (2026-11-29)
- [0006. Admin Update-Available Notice & Outbound Calls from the Worker](0006-admin-update-notice-and-outbound-calls.md) — **Accepted** (2026-12-02)

## Template

Create numbered files (`0001-short-title.md`) using this structure:

```markdown
# NNNN. Decision Title

- **Status:** Proposed | Accepted | Superseded by NNNN
- **Date:** YYYY-MM-DD

## Context
What constraint, requirement, or problem forces this decision?

## Decision
What concrete choice are we locking in (including exact scope and boundaries)?

## Alternatives & Tradeoffs
What other options were considered, and why were they rejected?

## Consequences & Verification
What becomes easier, harder, or constrained (free-tier limits, browser compatibility, portability), and how do we test/enforce it?
```
