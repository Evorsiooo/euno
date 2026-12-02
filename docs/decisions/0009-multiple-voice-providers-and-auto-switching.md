# 0009. Multiple Voice Providers & Automatic Switching

- **Status:** Accepted
- **Date:** 2026-12-02
- **Amends:** [0001](0001-core-broadcast-architecture.md) and [0003](0003-runtime-stack-platform-adapters-and-portability.md) (`VoiceTransport`)

## Context

ADR 0003 defines one `VoiceTransport` contract and names Cloudflare Realtime, LiveKit Cloud and Daily as possible providers. Only a Cloudflare adapter exists. `audit-platform.md` (finding B1, `VERIFIED` against Cloudflare's official API description) reports that this adapter calls rooms and tokens endpoints that the raw Cloudflare SFU API does not list; rooms and participant tokens belong to a different Cloudflare product (RealtimeKit). Its test uses a mock written from the same invented API, so it proves nothing about Cloudflare.

The owner asked whether all three provider kinds could be implemented, with usage tracking and automatic switching when one nears its limit, including during a broadcast.

## Decision

1. **Multiple voice providers behind the one `VoiceTransport` contract.** The three kinds under consideration:
   - Cloudflare SFU;
   - a RealtimeKit-style room provider;
   - LiveKit or Daily.
   **Cloudflare's own voice service is the first provider.** Others are backups behind the same contract and come later; which ones, and in what order, is not decided. Which Cloudflare product that is (raw SFU or RealtimeKit) is settled when the adapter is redesigned, against Cloudflare's official docs (see [`docs/open-questions.md`](../open-questions.md)).
2. **Usage tracking per provider** (ADR 0008).
3. **Automatic switching** to another provider when the active one nears its limit, **including in the middle of a broadcast**.
4. **Mid-broadcast switching is not seamless.** A brief reconnect is accepted by the owner and must be documented as such. It must not be described as seamless.
5. **Admin controls it.** Switching thresholds are admin-configurable and automatic switching can be turned off (ADR 0008).
6. **The existing Cloudflare voice adapter must be fixed.** It is unverified and likely wrong against Cloudflare's docs. The fix must be verified against the official documentation, and its test must exercise the real API contract, not an invented mock. The contract itself is redesigned ([ADR 0013](0013-rewrite-playback-machine-and-redesign-platform-pieces.md)); the audit notes it lacks a `sessionId` source.

## Alternatives & Tradeoffs

- **One provider only (rejected):** A single provider's free allowance becomes a hard stop for live shows.
- **Seamless failover (not promised):** Not required by the owner and not claimed.

## Consequences & Verification

- Needs a provider-neutral usage metric for voice (ADR 0008) and a switching policy owned by `platform/`, not by `modules/` (ADR 0005: pooling/swapping providers belongs in `platform/`).
- Tests must cover: threshold crossing, switching disabled, reconnect behavior mid-broadcast, and the fixed Cloudflare adapter against the documented API.
- Per ADR 0001 and `features.md`, live voice reaches listeners through the voice service (music does not), so listener count drives voice usage. Free limits are measured differently by provider type (participant-minutes versus data volume), which matters for provider choice. Backup providers and any per-listener budget are open; see open questions.
