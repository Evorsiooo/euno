# Architecture Decision Records

There are **five** ADRs. Each covers one area and is the single current source for it. Edit them in place when a decision changes; do not add a new ADR to correct an old one.

| ADR | Read it when working on |
|---|---|
| [0001. Core broadcast & studio](0001-core-broadcast-architecture.md) | Playback, Auto-DJ, studio, polling transport, listener device tiers |
| [0002. Media ingest & storage pipeline](0002-zero-vps-media-ingest-pipeline.md) | Uploads, formats, `Prepare`, imports |
| [0003. Stack, hosts, platform contracts, usage & voice](0003-runtime-stack-platform-adapters-and-portability.md) | Hosts, database, storage, coordinator, usage limits, voice providers, setup |
| [0004. Control plane, auth, security & outbound calls](0004-control-plane-concurrency-and-auth.md) | Routes, auth, secrets, rate limits, user-facing messages, update notice |
| [0005. UI, UX process, mechanical locks & verification](0005-ui-architecture-ux-process-and-modules.md) | UI rules, modules, lint locks, CI, reviews, "complete" rules |

Detail that does not fit an ADR: [`../architecture/multi-host.md`](../architecture/multi-host.md) (hosts and setup, with sources). Product questions waiting for the user: [`../open-questions.md`](../open-questions.md).

## Old numbers 0006 to 0015

Files `0006` to `0015` are one-line pointers kept so old links and code comments still work. Their content was merged into the ADRs above on 2026-12-02.

## Template (only for a genuinely new area)

```markdown
# NNNN. Title

- **Status:** Accepted
- **Date:** YYYY-MM-DD

## Context
## Decision
## Alternatives & Tradeoffs
## Consequences & Verification
```
