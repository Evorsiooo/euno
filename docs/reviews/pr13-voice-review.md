# Review of PR 13: voice contract, router and Cloudflare adapter

Reviewer: independent, read-only (a fresh agent with no writer history). Spec: AGENTS.md, ADR 0003 (decisions 3, 5, 7), `multi-host.md` section 4, ADR 0004, and the diff.
Labels: VERIFIED = read in code, reproduced, or fetched from the official docs. UNKNOWN = cannot be decided from the repo.

## Verdict: PASS (after one round of fixes)

First review (head 82981ab): FAIL, 3 BLOCK and 12 WARN. Re-review (head 9c3fe19): PASS, no BLOCK, 4 WARN. Those 4 WARN were fixed in the next commit.

## First review: BLOCKs, all fixed

1. A pre-warmed backup was counted as "used", so the plan never switched to it. Fixed: `usedProviderIds` means "was active"; warming does not change it.
2. Nothing recorded a switch, so "no switching back" could not be enforced. Fixed: `join` commits a move to a different provider, and `commitSwitch` does it explicitly.
3. A failed budget read made `join` reject, which could cut the DJ. Fixed: a failed read is treated as "has budget" and logged.

Test added for the exact path (prepare, pre-warm, switch, never back): `tests/platform/voiceFlow.test.ts`.

## WARNs fixed

Pause rule made the same at start and mid-show; `backupProviderId` meaning documented; listeners see "paused" when a provider fails; failure detail goes to a log hook, never into messages; token window capped at the documented 100 days; vendor names removed from the generic contract; stale open question removed and renumbered; pricing link unified; `architecture.md` updated; missing tests added; listener join serialisation, fail-open on a broken limits store, DJ failover order and who commits a switch are now stated in code comments and `multi-host.md`.

## Verified

- Create-meeting and add-participant paths, body fields and response shape match the official API reference. Pricing page: 10,000 audio-only participant-minutes included for all accounts. A session ends after the last participant leaves, so `closeRoom` doing nothing is consistent with the docs.
- The request timer covers the body read (a stalled body is bounded, tested). The API token never appears in an error or log line.
- No vendor SDK imports; boundaries lint clean. No leftover references to the old rooms and tokens API.

## Not verified (UNKNOWN)

- Behaviour against a real Cloudflare account; whether ready-made audio-only presets exist; whether listen-only or livestream use is cheaper.
- Daily and LiveKit claims (those adapters are not part of this change).
- Whether the future route will serialise listener joins; the router documents that the caller must.
- Mutation testing does not cover `platform/` (only `core/` and `defineRoute`); the voice code is covered by unit and property tests only.
