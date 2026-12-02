# Architecture Decision Records (ADRs)

Significant technical choices—runtime, framework, styling system, database, audio transport/codecs, and storage layout—must be recorded here before implementation relies on them.

## Foundation Roadmap & Index

The first five foundational decisions below were locked before repository scaffolding or feature planning began; later decisions are appended as needed. The 2026-12-02 decisions 0006 to 0015 amend some earlier ADRs, as noted in each:

- [0001. Core Broadcast & Studio Architecture](0001-core-broadcast-architecture.md) — **Accepted** (2026-11-29)
- [0002. Zero-VPS Media Ingest, Codecs & Storage Pipeline](0002-zero-vps-media-ingest-pipeline.md) — **Accepted** (2026-11-29)
- [0003. Runtime Stack, Platform Adapters & Free-Tier Portability](0003-runtime-stack-platform-adapters-and-portability.md) — **Accepted** (2026-11-29)
- [0004. Control Plane, Concurrency, Auth & Abuse Protection](0004-control-plane-concurrency-and-auth.md) — **Accepted** (2026-11-29)
- [0005. UI Architecture, UX Process, Mechanical Locks & Modules](0005-ui-architecture-ux-process-and-modules.md) — **Accepted** (2026-11-29)
- [0006. Admin Update-Available Notice & Outbound Calls from the Worker](0006-admin-update-notice-and-outbound-calls.md) — **Accepted** (2026-12-02)
- [0007. Serverless by Design & Multi-Host Portability](0007-serverless-by-design-and-host-portability.md) — **Accepted** (2026-12-02)
- [0008. Host-Independent Usage Tracking & Admin-Configurable Limits](0008-usage-tracking-and-admin-configurable-limits.md) — **Accepted** (2026-12-02)
- [0009. Multiple Voice Providers & Automatic Switching](0009-multiple-voice-providers-and-auto-switching.md) — **Accepted** (2026-12-02)
- [0010. Polling Transport for Chat & Studio Control](0010-polling-transport-for-chat-and-studio-control.md) — **Accepted** (2026-12-02)
- [0011. No Email Feature](0011-no-email-feature.md) — **Accepted** (2026-12-02)
- [0012. Verification Process: Real CI, Stored Reviews & Honest Completion](0012-verification-ci-and-honest-completion.md) — **Accepted** (2026-12-02)
- [0013. Rewrite the Playback Machine & Redesign Audited Platform Pieces](0013-rewrite-playback-machine-and-redesign-platform-pieces.md) — **Accepted** (2026-12-02)
- [0014. Multi-Host Design: Thin Host Entries, Coordinator in the App Database, Self-Setup](0014-multi-host-design.md) — **Accepted** (2026-12-02)
- [0015. Vague, Generic User-Facing Messages](0015-generic-user-facing-messages.md) — **Accepted** (2026-12-02)

Undecided items are listed in [`../open-questions.md`](../open-questions.md). Decisions amended later keep their original text and gain an "Amended by" line.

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
