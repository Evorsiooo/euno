# Architecture

How the code is organised and the rules it must keep. Why it is this way is in the [decisions](decisions/README.md); what is built and what is open is in the [roadmap](roadmap.md).

## Layers

Code depends inward, toward `core/` and the interfaces in `platform/`. Lint enforces it.

| Folder | Holds | Must not |
|---|---|---|
| `core/` | pure logic: clock sync, playback state machine, mixing, schedule, track picking | use a UI framework, vendor SDK, database or module |
| `platform/` | interfaces (`Database`, `ObjectStorage`, `Coordinator`, `VoiceTransport`, `Auth`, usage), their adapters, the database schema, admin settings | |
| `worker/` | the shared server app: `config.ts`, `app.ts` (`createApp`), routes | know which host it runs on |
| `hosts/` | one thin entry per host (`cloudflare/`, `node/`) | hold routes or rules |
| `app/` | the screens (React): `features/`, `entities/`, `shared/ui/`, `shells/`, `widgets/`, and your own `custom/` | |
| `modules/` | [optional features](../modules/README.md) | be imported by the rest of the code |
| `packages/client/` | [the client library](../packages/client/README.md) for other websites | |

Something that breaks playback, scheduling, uploading, the live studio, sign-in or usage safety when switched off is not a module. It belongs in `core/`, `platform/` or `app/`.

## Server

- A host reads its settings once, builds the services and calls `createApp`. The settings and hosts are described in [multi-host.md](architecture/multi-host.md).
- Every route is declared with `defineRoute`, which requires sign-in rules, a rate limit and input checking. The routes are in `worker/routes/`.
- The app applies its own database migrations on the first request. After changing the schema run `drizzle-kit generate`, then `npm run db:bundle`.
- The coordinator (who is live, rate limits, counters) is a Durable Object on Cloudflare and lives in the app's database elsewhere.
- Every tuning number is an admin setting in `platform/settings/`. A module keeps its own in its folder.
- Usage is counted per provider against limits the admin can change or switch off. Optional work (uploads, pictures, history, recordings, module extras) is refused or skipped near a limit. Playback, sign-in and the health check never are.

## Data and control

- **Data (large, cacheable):** audio and pictures go straight between storage and the browser. Listening never costs a database write or a server proxy per listener.
- **Control (small, consistent):** the schedule, the timeline and the live show are stored in the database and written only when they change. Everyone reads the same answers, with cache headers. The Cloudflare host also keeps public answers in Cloudflare's cache; the Node host keeps them in memory, for as long as each says.
- **Live:** chat and studio control are polled, not pushed. During a show listeners' players copy the DJ's desk from polled commands; only the voice travels live, through a voice provider ([ADR 0001](decisions/0001-core-broadcast-architecture.md)).
- **Media work** (checking, measuring and converting audio) happens in the admin's browser.

## Schedule

**Rules** (`core/schedule/`, pure code). A show is set in the station's time zone (the `station.timeZone` setting): first local date, wall-clock start `HH:MM`, length in minutes, repeat (`none`, `weekly`, `biweekly`), an optional last date, and dates to skip. A time that does not exist on the day clocks jump forward is moved later by the length of the jump (02:30 becomes 03:30); a time that happens twice starts at the first one; a show's length is real elapsed time. A show that overlaps another is refused when it is saved; the check compares real occurrences day by day for `schedule.conflictCheckDays` days from the latest of both shows' first days and today, so a clash that only appears around a clock change is found. Back-to-back shows are allowed. Two admins saving at once cannot both pass the check (each save is guarded by a revision number in `schedule_state`).

**Public route, cached, no query string:** `GET /api/schedule`

```
{ "ok": true,
  "serverTimeUtcMs": 1790000000000,      // when this answer was built; the cache may make it stale, use /api/clock to sync
  "timeZone": "Europe/Paris",
  "fromUtcMs": 1789938000000,            // start of the station's local day when built
  "toUtcMs": 1790542800000,              // fromUtcMs + schedule.publicWindowDays local days
  "cut": false,                          // true: the list limit left shows out, and toUtcMs is the first one left out
  "shows": [                             // every airing that is on air at some moment in the window, by start time
    { "showId": "…", "title": "…", "description": "…", "hosts": ["djname"], "artworkUrl": null,
      "startUtcMs": 1790000000000, "endUtcMs": 1790003600000 } ] }
```

"On now" is a show with `startUtcMs <= now < endUtcMs`, using the synced clock; "up next" is the first show after that. The answer holds at most `schedule.publicMaxShows` airings. No account ids, no hidden fields. Cache time is the `server` group's public cache setting.

**Admin routes** (`schedule:write`, admin only, never cached): `GET /api/admin/schedule` (the rules and the time zone: `{ ok, timeZone, shows: [{ id, title, description, djs: [{id, username}], startDate, startTime, durationMinutes, repeat, untilDate, skipDates, playlistId, artworkUrl }] }`), `POST /api/admin/schedule/save` (create without `id`, change with `id`; answers `409` with `error.code` `SCHEDULE_CONFLICT` and `conflict: { showId, title, startUtcMs }` for an overlap), `POST /api/admin/schedule/delete` (`{ id, scope: "all" | "one" | "later", date }`; for a repeating show `one` skips that date and `later` ends the show the day before; a one-off show is removed whatever the scope). All limits (lengths, counts, horizon) are the admin `schedule` settings group. A show can name the playlist that plays during it (`playlistId`).

## Auto-DJ

**Advance** (`core/automix/advance.ts`, pure; `worker/autoDj.ts`). Each channel has one timeline, stored as one row (`auto_dj_state`). Listeners never pick tracks. When `GET /api/timeline` or `GET /api/now-playing` is asked and the last item starts less than `autoDj.refillSeconds` from now, the server picks more tracks up to `autoDj.lookaheadSeconds`; a revision number lets only one of two simultaneous requests win. Nobody asking means no work and no writes. After a quiet stretch in which the whole timeline has ended, the next track is joined partway, where it would be if the station had played on ("virtual on air", ADR 0004); nothing is written while idle. While the timeline is low but still playing, only one request every `autoDj.refillGapSeconds` computes the refill.

**What it picks:** the enabled playlists by their modes, with the rotation windows and tempo matching; the library (without jingles) when no general, sequential or fallback playlist has tracks; while a show that names a playlist is on, that playlist (in its order if it is sequential) plus the "every X" playlists, so station IDs keep playing. A failed refill answers with the timeline already stored. The same song does not play twice in a row while there is another: play limits give way first, and where a removed song closes a gap the repeat leaves the list too. A refill reads a few tracks of each playlist at a random or remembered place, found by index, so its cost follows the number of playlists, not their size. Known cost: `now-playing` reads the stored timeline on uncached requests. A change on the Playlists or Schedule screens (a playlist saved, deleted or its tracks changed; a show saved or deleted) picks the lined-up tracks again at once: the track on air and any starting within the studio's queue delay stay, and so do those a DJ or a listener request queued or moved; an ordered playlist keeps its place. Other changes (settings, tracks added in bulk by an import or an upload) apply to tracks picked afterwards.

**Public answer:** `GET /api/timeline?channelId=` (cached): `{ ok, serverTimeUtcMs, items: ScheduledTimelineItem[], tracks: { [trackId]: { title, artist, album, coverUrl } } }`, plus `paused: true` while a DJ has paused the music. Tracks hidden by Jingle Mode are not named. The advance also writes the `now_playing` row (never over a live show's). Channels other than `default` advance only if they exist in the database. During a live show the studio changes this timeline and can take over what listeners hear ([ADR 0001](decisions/0001-core-broadcast-architecture.md), decision 8). A deleted track is taken off what is still to come.

## Pictures (show artwork, station logo, track covers)

- One upload for every picture: the browser shrinks and recompresses it (public settings group `images`: size limit, longest side, quality, link time), asks `POST /api/admin/images/start`, sends the bytes straight to storage, then `attach` checks the size and first bytes (png, jpeg, webp; no SVG) and points the owner at it. `remove` takes it away. Who may do it follows the owner: a show needs `schedule:write`, the logo a site admin.
- `image_refs` (migration 0014) says which stored file each owner shows. Files are stored once per content hash under `images/`; a file nothing points at is deleted after a replace, a removal or a show's deletion.
- Read back as `artworkUrl` (both schedule reads), `logoUrl`, `logoDarkUrl`, `wideLogoUrl` and `wideLogoDarkUrl` (the station's four logos, `GET /api/station-settings`) and each track's `coverUrl` (`GET /api/timeline`).
- A track's cover is read from its mp3 or m4a tags on upload and sent after the track is added; deleting the track removes it. It also stays inside the audio file (stripping it is not built).
- As with audio, the content hash is what the admin's browser says it is. Not checked: a same-picture upload landing at the very moment the last use of it is removed.

## Rules that always hold

- **Three Clock Roles:** Client and sync code must never mix wall-clock time (`Date.now()`-style local clocks) with elapsed timers or shared schedule math. Keep *server-offset time* (sync/schedule), *monotonic elapsed timers* (watchdogs/timeouts/drift), and *local display time* strictly separate.
- **UTC & Integer Base Units:** Store and transmit timestamps in UTC; apply IANA timezones only for calendar recurrence rules (handling DST transitions) and human presentation. Accumulate durations, offsets, and byte ranges in exact integer units (milliseconds, samples, bytes).
- **Atomic State & Cross-System Consistency:** Multi-step metadata updates run as one atomic `Database.batch()`. Concurrent state handoffs (such as going live or editing schedules) require atomic conditional updates or TTL leases. Operations spanning object storage and database records require defined ordering, idempotency, and orphan cleanup.
- **Persistent Playback Shell:** Public listener audio lives in a top-level shell that stays mounted across route navigation so browsing the schedule or station pages never interrupts playback.
- **Outbound calls from the server** are exceptions that need a recorded decision ([ADR 0004](decisions/0004-control-plane-concurrency-and-auth.md)). Besides storage and voice providers: the update check against GitHub Releases (admin only, cached, can be off), sign-in with an outside provider, the bot check, a Turso database, the MusicBrainz album lookup (off by default), and the lyrics, webhooks and AI control modules. None sends station data beyond what its job needs, and addresses typed by people may not point at private networks.
- **Hostile Runtime Assumption:** Assume restricted in-app WebViews, mobile OS background timer throttling, varying codec support, mid-session audio route changes, and sleep/wake network drops.

