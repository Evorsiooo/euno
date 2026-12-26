# 0002. Zero-VPS Media Ingest, Codecs & Storage Pipeline

- **Status:** Accepted
- **Date:** 2026-11-29

## Context

Removing `euno-radio` eliminates any mandatory VPS for downloading, probing, or preparing audio. At the same time, prior failures in the earlier prototypes, including `euno-radio`, showed three problems that the ingest pipeline must prevent:
- Importing 1,000 tracks exhausting daily database limits via per-item roundtrips and sequential re-checks.
- Raw `yt-dlp` / multi-container uploads (`ogg`, `opus`, `webm`, `wav`) breaking mobile/WebKit playback or wasting storage.
- Worker memory exhaustion from buffering uploaded files, missing magic-byte verification, sequential single-threaded `Prepare` checks, and orphaned storage objects.

## Decision

1. **Universal Stored Formats & Browser Conversion:**
   - Store only universally playable compressed audio formats: **`.m4a` (AAC-LC in MP4)** and **`.mp3`**.
   - Uploaded `.mp3` files pass through without double-lossy re-encoding. Non-universal formats (`.wav`, `.flac`, `.ogg`, `.opus`, `.webm`) are transcoded client-side to `.m4a` in the Admin browser before upload. The browser's own decoder reads them and its WebCodecs AAC encoder writes them; where a browser has none, a WebAssembly build of FFmpeg's AAC encoder does (`mediabunny` and `@mediabunny/aac-encoder`, MPL-2.0; the encoder inside is LGPL 2.1 or later, and the licence notice served with the app is `public/third-party-notices.txt`). The encoder is about 1.1 MB and is loaded only when a file needs converting. Which audio a browser can decode is up to the browser (decided 2026-12-22).
   - Strip bloated embedded artwork from audio payloads and resize/compress cover images client-side into web-ready artwork assets.
   - Keep exact file size limits, encoding bitrates, and cover dimensions configurable rather than hardcoded in this decision.

2. **Parallel Client-Side `Prepare` Pipeline:**
   - All heavy media processing runs **100% client-side in the Admin browser** (or the optional local companion), never on serverless edge compute.
   - Run independent ingest tasks concurrently with a **Web Worker pool** (bounded to hardware concurrency): structural container probing, conditional transcoding, SHA-256 content hashing, exact integer-millisecond duration probing, absolute EBU R128 loudness (`integratedLufs`), BPM/beatgrid/cue analysis, artwork compression, and tag cleanup + public catalog metadata enrichment (so lyrics and artwork match reliably without YouTube Music scraping).
   - As built, only the audio analysis runs in Euno's worker pool. Converting, hashing, tags and cover pictures are started from the page itself (moving them into the pool is not done).
   - **Analysis as built** (decided 2026-12-22):
     - The beat's place is stored with the tempo. Energy is a rule of thumb (loudness and how often the level jumps). The key is matched against the Krumhansl-Kessler profiles and left empty when nothing fits (`prepare.minKeyCorrelation`). None of this is validated on a real library.
     - Tags lose video-site labels and stray spacing. A missing title or artist is read from an "Artist - Title" file name.
     - The catalog is MusicBrainz, asked by the server only to fill a missing album. It is **off until an admin turns it on** and gives a contact address (`library.catalogLookup`, `library.catalogContact`): it sends the title and artist outside the station, MusicBrainz asks for that contact and at most one request a second, and its service is free for non-commercial use only. It can answer "busy" on a shared host address; the track then keeps its own tags.

3. **Write-Once Content-Addressed Upload & Single Verification Gate:**
   - **Resumable deduped bulk flow:** Compute SHA-256 hashes client-side and check existing hashes in bulk before uploading; re-dropping a partially uploaded folder automatically skips finished tracks.
   - **Request size** (decided 2026-12-22): start and finish carry `library.maxFilesPerRequest` files, seed 5. A finished file costs about seven calls to the database and storage; Cloudflare's free plan allows 50 subrequests to outside services per request and 1,000 to its own (https://developers.cloudflare.com/workers/platform/limits/, read 2026-12-22), so a station on an outside database or bucket stays under it. Database writes are about four per new track.
   - **Presigned direct-to-storage PUTs:** Mint short-lived presigned upload URLs constrained by size/type/TTL so audio bytes never buffer in serverless compute memory. Each stored asset records its `storageTargetId` (for multi-bucket S3 routing), and content-addressed keys are **write-once** (create-if-absent so a client can never overwrite an existing hash).
   - **Atomic `finalize` verification + batched DB commits:** A single `finalize` gate verifies object `HEAD` size, reads leading container bytes via range request to validate real MP4/MP3 magic bytes (never trusting extensions or MIME headers), checks by further small ranges that an mp3 has an MPEG layer III frame where its sound should start and an m4a has a `moov` box, validates strict metadata bounds, and commits tracks in chunked batch DB transactions.
   - **The content hash is taken from the browser** (decided 2026-12-22). The server cannot hash a whole file within serverless CPU limits, and only an admin can upload. A wrong hash is harmless: it names the file the same admin sent, the upload link fixes its size, and keys are write-once, so it can never replace other audio.
   - **Orphan & reference-counted cleanup:** Expired `pending` uploads are swept from their target bucket; stored audio/artwork is removed from `storageTargetId` only when zero tracks, in the library or in the trash, reference that `(storageTargetId, hash)`.
   - **Song trash (decided 2026-12-26):** removing a track, by any way (screen, bulk, AI tool, module), moves its row from `tracks` to `track_trash`; it leaves every playlist and the running order, so nothing can list or play it, and no other query has to know the trash exists. Restoring puts the row and its playlist places back. Audio is deleted only when the trash row goes: after `trash.keepDays` (swept with the other clean-up), longest first when no storage can take a new file (`trash.freeSpaceWhenFull`), or by an admin on the Trash screen. Room is made only for stored files that really fill a storage's size cap (never for upload reservations, and not for a lower `storage.bytes` usage limit). Because an upload declares its size before the file arrives, someone who may upload can make room for one request's worth of files (at most `trash.purgeBatch` songs) without sending them, once a storage is nearly full. Uploading the same file again restores it. Modules are refused "delete for good".
   - **Backups (decided 2026-12-26):** to one S3 storage of their own, set on the site. A storage the songs are in is refused (checked by writing a file and looking for it through every song storage). Site admins only; modules are refused these routes, and the AI tools cannot change the backup or trash settings.
     - A backup is the database as JSON pieces plus the stored files, pooled under `files/` so each is copied once. Left out of the database: short-lived state and codes, counters, unsent webhooks, the app's generated secrets and the backups' own tables. `light` leaves song audio out; `full` copies it. A manifest is written last, and `index.json` lists the finished ones, so another install can read them. The bucket holds password hashes and sealed storage keys and is not encrypted by the app: it must be private.
     - The work is cut into steps that save where they are (`backups.requestsPerStep`), because no host is assumed to run anything by itself (ADR 0003, no cron): an open Backups page drives them, and so do visits, including listeners'. A backup that is due starts at the next visit. Work that fails `backups.attempts` times in a row, cut-off steps included, is given up.
     - `backups.keep` backups are kept, and apart from them `backups.safetyKeep` made before restores. A copied file goes when no kept backup uses it; nothing is removed while a kept backup was made by another install.
     - A file that its storage does not give, or above `backups.maxFileMb`, is left out and counted on the backup.
     - The tables are read one after another while the station runs, so a row can point at one made after its table was read: restore leaves such a row out.
     - Restore first backs up what is there, then empties and rewrites the tables piece by piece (the restoring account is kept), then looks for every file: where it should be, in the other connected storages, then in the backup. What it cannot find is named. Storages connected now stay as they are; the backup adds any other, switched off for uploads. A storage that does not answer is retried, then its files count as missing. Songs in the trash get their full time again. Sign-ins of AI apps and import keys come back as they were then. A restore that stops part way is reported as incomplete; no backup is made until another restore finishes or the admin says to keep the station as it is. Rows left out are counted in the report.
     - The site is inconsistent while it runs. A backup from a newer version is refused; a data change made by a later migration is not replayed on older rows. Storage keys only open where the session secret is the same; elsewhere they are typed again. On a new install, a backed-up account with the restoring admin's username is not brought in.
     - UNKNOWN until run on a real account: whether a step fits Cloudflare's free CPU limit of 10 ms, and how large a file can be copied within its memory and time limits.

4. **Playlist Imports, AzuraCast Migration & Optional Companion (`modules/importers`):**
   - Core `euno` handles browser file/folder uploads (zero VPS), including importing **`.m3u` / `.pls` playlists** alongside audio folders so switchers keep existing playlist groupings.
   - Expose an authenticated **Bulk Ingest API contract** (`modules/importers`). **As built** (decided 2026-12-23): under `/api/modules/importers/v1`, with `Authorization: Bearer <key>`: `GET limits`, `POST upload/start`, `POST upload/finish`, `GET playlists`, `POST playlists`, `POST playlists/tracks`. Upload start and finish take the same bodies and follow the same checks as the Library screen. An admin makes and removes keys on the Modules page; only a key's SHA-256 is stored. A key made by an account stored here stops working when that account is no longer an administrator; one made by someone signed in from another site lasts until removed. Changing a password does not stop keys. What a key adds is written to the audit log under the account that made it, with the key's name. The API supports:
     - An **AzuraCast migration adapter** (backup/read-only API export mapping playlists, rotation rules, schedules/timezones, metadata, cues, LRC lyrics, and DJ accounts, flagging any unsupported VPS-only items clearly). **As built** (2026-12-23): the admin's browser reads AzuraCast's API with an AzuraCast API key (the key is not kept and the Worker never sees it) and adds what it finds through the same uploads and routes as the Admin screens. It only reads. Songs already here keep their details, playlists are matched by name, and running it again adds only what is missing. The report lists what was not copied: passwords, song request choices, playlists of streams, playlists or requests, stream outputs, relays, podcasts, file transfer accounts, history and custom code. Written from AzuraCast's published API description and source and tested against a stand-in; never run against a real AzuraCast. Reading a backup file is not built; it is Phase 7 ([roadmap](../roadmap.md#phase-7-checklist), decided 2026-12-23).
     - An optional zero-VPS **local companion CLI/app** (running on the admin/DJ's own machine for YouTube video/playlist `yt-dlp` imports + `Prepare`, large CORS-locked migrations, and local Mixxx/BUTT DJ audio bridging) or an optional self-hosted importer.

## Alternatives & Tradeoffs

- **Re-encoding uploaded `.mp3` to `.m4a` (rejected):** Avoids double-lossy degradation and saves significant browser CPU during 1,000-track MP3 uploads; minor VBR MP3 seek variance is absorbed by the playback drift servo.
- **Server-side Worker hashing/transcoding or embedded YouTube scraping (rejected):** Exceeds edge CPU/RAM ceilings and hits datacenter IP bot blocks.
- **Unchecked extension validation / sequential upload checks (rejected):** Leaves security holes, fragmented error states, and slow single-threaded imports.

## Consequences & Verification

- **Decided elsewhere:** storage and database interfaces, batch sizes and quotas ([ADR 0003](0003-runtime-stack-platform-adapters-and-portability.md)); upload API keys (decision 4 above and [ADR 0004](0004-control-plane-concurrency-and-auth.md)).
- **Required checks:**
  - Reject spoofed extensions and malformed headers at `finalize` via magic-byte range checks.
  - Block overwrite attempts on existing content-addressed keys.
  - Verify interrupted 1,000-track imports resume cleanly without duplicate objects or per-item DB write explosions.
  - Verify orphan cleanup for abandoned `pending` uploads and reference-counted deletion when tracks share hashes.
