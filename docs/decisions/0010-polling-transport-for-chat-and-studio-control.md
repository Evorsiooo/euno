# 0010. Polling Transport for Chat & Studio Control

- **Status:** Accepted
- **Date:** 2026-12-02

## Context

Live features (public chat in `modules/chat`, studio command traffic such as deck/crossfader control) need a way to move small messages between browsers and the control plane. The code today has no WebSocket, SSE or long-lived connection anywhere (`free-tier-hosting-verification.md`, section 1a). `euno` targets many hosts (ADR 0007), and not every host or free tier supports long-lived connections the same way.

## Decision

- Chat and studio-control messages use **polling** (client-initiated plain HTTP requests). This works on every host.
- WebSockets and Server-Sent Events are **not** used for these features.
- Live voice audio is a separate concern and stays on the voice providers (ADR 0009).

## Alternatives & Tradeoffs

- **WebSockets (rejected):** Host-dependent; needs connection-holding infrastructure that not every free host offers.
- **SSE (rejected):** Long-lived responses have the same host-dependence.
- **Cost of polling:** More requests and added latency compared with push. The polling interval is not decided here; it is chosen at implementation, and the requests it generates count in usage tracking (ADR 0008).

## Consequences & Verification

- `modules/chat` and the Live Studio command protocol must be designed over plain request/response.
- Poll endpoints must go through `defineRoute`, be rate-limited, and be cancellable/backoff-safe on the client (AGENTS "Client Networking").
- Tests must show the features working with no WebSocket or SSE available.
