# Review of PR 26 (voice default limits, docs only)

Verdict: no BLOCK, 3 WARN, rest PASS.

## BLOCK
None. Three files changed, no new ADR or file, no name or session link, no em dashes.

## WARN
1. docs/roadmap.md:52 (Phase 4 line): "voice provider priority and auto-switch (settings exist from Phase 2 step 3)". Now contradicts multi-host.md:161 and roadmap.md:34, which say those settings do not exist in code yet. Change to "settings come from Phase 2 step 3".
2. docs/architecture/multi-host.md:137 says the router picks the provider "by admin priority" and is built "from the voice settings above". Line 28 says "voice from settings". Code has no such stored settings: worker/services.ts:84-90 hardcodes the order, and autoSwitch is only a function argument (VoiceRouter.ts:72). Line 161 now says they do not exist, so 137 and 28 are stale. Suggest "by a fixed order for now (admin priority setting is Phase 2 step 3)".
3. docs/architecture/multi-host.md:161 cites a "hardcoded-values audit" for VERIFIED. That audit is not in the repo. My grep agrees (no voice preset, no priority, auto-switch, prepare or stored setting in worker/ or hosts/). Say "VERIFIED by grep of the code, 2026-12-04" or cite the file.
   Also "the pause rule": the pause behaviour is in code (planVoice listenersPaused, VoiceRouter.ts:94-95 returns `paused`). Only a stored setting for it is missing. Reword "no stored setting for the pause rule".

## NOTE
- multi-host.md:152 Daily source label is "VERIFIED" with no date. The verification file gives no per-row date for Daily; add "2026-12-02" only if the owner confirms.
- multi-host.md:143-144 still say "built after #1 works" and roadmap.md:34 and 43 say Daily and LiveKit are "parked, no phase". These are consistent with each other. The old "not scheduled" statement is kept, which is correct (the adapters are not scheduled; only the metric and preset data are).

## PASS (checked against free-tier-hosting-verification.md and the repo)
- `voice.minutes`, per provider, per month: matches platform/adapters/cloudflare/usageSources.ts:33-37 (window month).
- Cloudflare 10,000 RealtimeKit audio participant-minutes, VERIFIED 2026-12-02: matches verification 11c. Pricing URL in the doc is the platform/pricing form already used at line 143.
- Daily 10,000, card UNKNOWN: matches 11c.
- LiveKit: no minutes default, allowance UNKNOWN, only 100 concurrent participants VERIFIED: matches 11c. `voice.peak_participants` marked as an example and as a Phase 2 voice task; the registry has no such metric (grep).
- Switch 80% matches both presets (softPercent 80 in cloudflare-d1-free.json:7 and cloudflare-workers-free.json:7).
- Prepare 70% labelled as Euno's choice. Matches usageBinding.ts (never returns prepare).
- Auto-switch on by default; order Cloudflare, Daily, LiveKit; at 100% music stays, "live voice paused", DJ never cut: consistent with ADR 0003 line 72 and multi-host.md section 4 point 9.
- SFU egress not used: consistent with RealtimeKit adapter.
- Values labelled seed data, replaceable, not constants: multi-host.md:147, ADR 0003:73.
- Section numbering: "section 4" reference at multi-host.md:202 is correct (## 4. Voice). ADR 0003:73 link to section 4 correct.
- Line 202 "Presets ship for Cloudflare Workers and D1 free plans" is still true (only those two preset files exist) and now points to section 4 for voice.
- ADR 0003 and roadmap.md:34 repeat the same values (70/80/10,000, LiveKit none) with no numeric conflict.
- Language is short and plain. Scope is docs only.

## Resolution
The three WARN items were fixed in the follow-up commit (roadmap Phase 4 wording, stale router and settings wording in `multi-host.md`, and the VERIFIED label now cites a search of the code). No BLOCK.
