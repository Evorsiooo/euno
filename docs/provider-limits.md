# Provider prices and limits

Every outside price, free allowance and limit that Euno states or ships, checked against the provider's own page. Re-checked every Wednesday.

## How to check

1. Open each source below and compare the value.
2. Change a value only from the provider's own page, and only when it states the value clearly. Otherwise leave it and label it UNKNOWN.
3. A change goes to every place listed for that value, with the new date.
4. Plan numbers live in [`plans.json`](../platform/adapters/usage/plans.json): change `hardLimit`, `checkedOn` and `sourceUrl` there. A new number needs a later `checkedOn` than before, or stations ignore it. Running stations read that file from `main` and ask their admin before using a new number, so merging is enough. Set `checkedOn` to today on every plan you confirm.
5. Also search for new provider numbers that are not listed here, and add them.

Do not change the file's path, or a plan's `id`, `provider` or metric names: stations already installed depend on them.

## Plan numbers (stations read these)

| Plan `id` | Value | Source | Checked |
|---|---|---|---|
| `cloudflare-workers-free` | 100,000 requests a day | [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) | 2026-12-26 |
| `cloudflare-d1-free` | 5,000,000 rows read and 100,000 rows written a day | [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/) | 2026-12-26 |
| `cloudflare-realtimekit-free` | 10,000 audio participant-minutes a month | [RealtimeKit pricing](https://developers.cloudflare.com/realtime/realtimekit/platform/pricing/) | 2026-12-26 |
| `daily-free` | 10,000 participant-minutes a month | [Daily pricing](https://www.daily.co/pricing/webrtc-infrastructure) | 2026-12-26 |
| `livekit-free` | 5,000 WebRTC participant-minutes a month | [LiveKit quotas](https://docs.livekit.io/deploy/admin/quotas-and-limits/) | 2026-12-26 |

These also appear in [multi-host.md](architecture/multi-host.md) section 4, [ADR 0003](decisions/0003-runtime-stack-platform-adapters-and-portability.md) section 7 and, for the 100,000 requests a day (and a figure worked out from it), two ticked boxes in the [roadmap](roadmap.md).

## Numbers the code is built around

A change here can break something, so it needs code work, not only a new number.

| Value | Where Euno uses it | Source | Checked |
|---|---|---|---|
| Workers free: 10 ms CPU a request | roadmap (first deploy), ADR 0002 | [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) | 2026-12-26 |
| Workers free: 50 outside requests and 1,000 to Cloudflare services a request | `platform/settings/` (library, trash, backups), `platform/adapters/images/SqlImageStore.ts`, ADR 0002, multi-host 3 | same | 2026-12-26 |
| Workers: 128 MB memory; 100 MB request body on the free Cloudflare plan | `platform/settings/backupsGroup.ts`; upload size seed in `libraryGroup.ts` | same | 2026-12-26 |
| D1 free: 1,000 queries per Worker call (paid 10,000); a batch counts as one | `worker/backupSteps.ts`, multi-host 5 | [D1 limits](https://developers.cloudflare.com/d1/platform/limits/) | 2026-12-26 |
| D1: 100 bound values and 100 KB of SQL per statement | `platform/adapters/backup/databaseCopy.ts`, `SqlPlaylistStore.ts`, library bulk bounds, multi-host 5 | same | 2026-12-26 |
| Durable Objects free: 100,000 rows written a day | multi-host 2 and 5 | [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) | 2026-12-26 |
| Workers: at most 100,000 password hashing rounds. **UNKNOWN**: not in Cloudflare's docs, and the local runtime accepts more | `WebCryptoAuthProvider.ts`, `hosts/cloudflare/worker.ts`, `worker/config.ts`, security settings | none found | 2026-12-26 |
| Signed storage links last at most 7 days (604,800 s) | `platform/adapters/cloudflare/storageRequests.ts`, upload link setting | [R2 presigned URLs](https://developers.cloudflare.com/r2/api/s3/presigned-urls/) | 2026-12-26 |
| MusicBrainz: about 1 request a second from one address | `worker/catalogLookup.ts`, `platform/settings/rateLimitsGroup.ts`, `app/features/library-upload/model/catalog.ts` | [MusicBrainz rate limiting](https://musicbrainz.org/doc/MusicBrainz_API/Rate_Limiting) | 2026-12-26 |
| Daily `user_id`: 36 characters. **UNKNOWN**: not found on the pages read | `platform/adapters/daily/DailyVoiceTransport.ts` | none found | 2026-12-26 |
| Discord webhook message: 2,000 characters | `modules/webhooks/events.ts` | [Discord webhooks](https://docs.discord.com/developers/resources/webhook) | 2026-12-26 |

## Numbers only the docs state

| Value | Where | Source | Checked |
|---|---|---|---|
| LiveKit free: 100 people at once, 50 GB downstream a month, requests fail once used up | multi-host 4 | [LiveKit quotas](https://docs.livekit.io/deploy/admin/quotas-and-limits/) | 2026-12-26 |
| Daily audio-only calls cost less than video | multi-host 4 | [Daily pricing](https://www.daily.co/pricing/webrtc-infrastructure) | 2026-12-26 |
| Cloudflare SFU and TURN: first 1,000 GB a month free | multi-host 4 (not used by Euno) | [SFU pricing](https://developers.cloudflare.com/realtime/sfu/pricing/) | 2026-12-26 |
| R2 free: 10 GB, 1M Class A and 10M Class B a month, free egress | multi-host 3 | [R2 pricing](https://developers.cloudflare.com/r2/pricing/) | 2026-12-26 |
| R2 needs a payment card. **UNKNOWN** | multi-host 3 and 7 | [R2 get started](https://developers.cloudflare.com/r2/get-started/) (a subscription checkout, card not stated) | 2026-12-26 |
| Daily free needs a card. **UNKNOWN** | multi-host 4 | not stated on the pricing page | 2026-12-26 |
| Turso free: 100 databases, 5 GB, 500M rows read and 10M written a month, no card, blocked past a limit | multi-host 3 | [Turso pricing](https://turso.tech/pricing.md) | 2026-12-26 |
| Backblaze B2: 10 GB free | multi-host 3 | [B2 pricing](https://www.backblaze.com/cloud-storage/pricing) | 2026-12-26 |
| Tigris: 5 GB, 10,000 writes and lists, and 100,000 reads free a month | multi-host 3 | [Tigris pricing](https://www.tigrisdata.com/pricing/) | 2026-12-26 |
| Netlify Database free: 48 compute units per database a period, sleeps after 5 idle minutes | multi-host 3 | [Netlify docs](https://docs.netlify.com/build/data-and-storage/netlify-database/billing-and-usage/) | 2026-12-26 |
| Oracle has Always Free virtual machines | multi-host 1 and 3 | [Oracle Always Free](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) | 2026-12-26 |
| Vercel Hobby: cron at most once a day | multi-host 3 | [Vercel cron](https://vercel.com/docs/cron-jobs/usage-and-pricing) | 2026-12-26 |
| Cloud Run needs billing enabled (whether that means a card is INFERRED) | multi-host 3 | [Cloud Run setup](https://docs.cloud.google.com/run/docs/setup) | 2026-12-26 |
