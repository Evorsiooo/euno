# Connecting other websites and programs to your station

You can [show the player](#the-player-iframe) on any website, [read what is on air](#the-now-playing-data), build [your own player](#the-headless-client), [sign your users in](#sign-your-sites-users-in-to-the-station), [connect AI apps](#ai-apps-mcp), [upload music from a program](#adding-music-from-a-program) and receive [webhooks](#webhooks).

## The player (iframe)

Replace `https://radio.example.com` with your station's address and paste this where you want the player:

```html
<iframe
  src="https://radio.example.com/embed"
  title="Radio player"
  width="100%"
  height="220"
  style="border: 0; max-width: 640px;"
  allow="autoplay"
  loading="lazy"
></iframe>
```

- It is one compact row (cover, track, mode, the next show, Play, "Open station") and works from 320 px wide. You choose the frame size; on a narrow page it needs about 220 px of height, on a wide one about 160.
- The theme (light, dark or follow the visitor's device) and how often it refreshes (every 15 seconds by default; a longer time uses fewer requests) are admin settings in the `embed` group.
- While the page is in a background tab the player stops asking the station for updates. While nothing is on air it asks less and less often, up to every 10 minutes (the `embed` group).

## The now-playing data

Your own page can read what is on air without the iframe:

```
GET https://radio.example.com/api/now-playing
```

It answers with JSON: `nowPlaying`, holding `mode` (`live`, `auto_dj` or `offline`), `voiceLive`, and `track` (`title`, `artist`, `album`, `durationMs`, `startedAtUtcMs` and, when there is one, `coverUrl`; or `null`). It is public and open to every website, so reading it from a page needs no sign-in. On Cloudflare most requests are answered from a cache, but a request that reaches the station's server still counts against a free hosting plan, so please read it no more often than every 15 seconds, and only while your page is visible. A longer interval protects the free plan. A query string does not change the answer.

## The schedule and up next

```
GET https://radio.example.com/api/schedule
```

It answers with JSON: `timeZone`, `serverTimeUtcMs`, and `shows`, the shows from today for the next days in start order. Each has `showId`, `title`, `description`, `hosts`, `artworkUrl`, `startUtcMs` and `endUtcMs`. The first show whose `startUtcMs` is later than now is the next one. It is public, cached and open to every website. Read it once when your page loads, not on a timer.

## The headless client

For a page or app with its own design, [`@euno/client`](packages/client/README.md) does the work. It is in this repository (`packages/client`) and is not published to a package registry. `npm run build:client` writes it to `dist/sdk/` as plain browser files; copy that folder to your website.

```js
import { createEunoClient } from "./sdk/index.js";
import { createEunoPlayer } from "./sdk/player.js";

const station = createEunoClient({ baseUrl: "https://radio.example.com" });
const { nowPlaying } = await station.getNowPlaying(); // also getSchedule, getRecentHistory, getReplays, getReplay

const player = createEunoPlayer({ baseUrl: "https://radio.example.com" });
playButton.onclick = () => player.play(); // browsers start sound only from a click or tap
player.subscribe(() => {
  const { status, track, live, voiceBlocked, idlePrompt } = player.getState();
  // show them; call player.resumeVoice() or player.confirmListening() from a click when asked
});
```

It is the station's own player without the screens: same timing, crossfades, DJ desk, jingle pads and live voice. `pause`, `setVolume` and `destroy` do what they say. With nothing on air the player's status stays `buffering` with no track; `getNowPlaying` says whether the station is `offline`. Pass `voice: false` to leave the voice out.

Before it works from another website:

- **Music:** the storage that holds the audio files must allow your website's address in its cross-origin (CORS) rule, or the browser plays silence or nothing. Files a station keeps on its own disk are readable by any website already.
- **Voice:** your website's address must be in the station's `http.allowedOrigins` admin setting. With the station's bot check on, voice is not available to other websites.

It has not been tried from a real second website, on a real phone, or with a real voice provider (UNKNOWN). Replays can be listed and read but the client does not play them.

## Building your own player

Without the client, or outside a browser, you can use the same public reads the built-in player uses. None needs a sign-in, and any website may call them.

| Read | What it gives |
|---|---|
| `GET /api/timeline` | `serverTimeUtcMs`, `paused`, `items` and `tracks` |
| `GET /api/clock` | `serverTimeUtcMs`, never cached |
| `GET /api/studio/sync?channelId=default` | what a live DJ is doing: see below |
| `GET /api/history/recent` | `entries`: the last tracks played, each `startedAtUtcMs`, `title`, `artist` |
| `GET /api/replays` and `GET /api/replays/show?id=` | published shows |

A station on its own server with no S3 storage keeps the files itself and gives their addresses as paths (`/media/...`), unless its owner set `PUBLIC_URL`. Put the station's address in front of such a path (`@euno/client` does this for you). The same goes for `uploadUrl` below.

**Playing in time with everyone else.**

1. Work out the server's clock. Read `/api/clock` a few times, note your own time when you send and when the answer arrives, and keep the reading with the shortest round trip: `offset = serverTimeUtcMs - (sent + received) / 2`. Measure your own times with a clock that does not jump (`performance.now()` in a browser).
2. Read `/api/timeline`. Each item has `itemId`, `trackId`, `mediaUrl`, `startUtcMs`, `durationMs` and `cueInMs`. `tracks[trackId]` has what you may show (`title`, `artist`, `album`, `coverUrl`); a track left out of `tracks` is a hidden jingle.
3. The item on air is the last one whose `startUtcMs` is not later than server time now. Play its `mediaUrl` from `cueInMs + (server time now - startUtcMs)` milliseconds. (An item with a `tempoRatio` plays at that speed while it overlaps the one before, for tempo matching. A simple player can ignore it and will be slightly out of step for that stretch.)
4. Each next item starts at its own `startUtcMs`. It may overlap the one before: crossfade across the overlap (`isJingle` items cut in without one). `integratedLufs` lets you even out loudness.
5. Read the timeline again before the items run out, and no more often than you need. An empty `items` means off air, unless `paused` is true: a DJ paused the music and the station is still on.

**Live shows.** While a DJ is live, `/api/studio/sync` answers `live: true` with a `snapshot` and recent `commands`, and `nextPollSeconds`: wait that long before asking again. A queue change shows as a higher `snapshot.queueSeq`: read the timeline again. The DJ desk (decks and crossfader in the snapshot, files in `deskTracks`) takes real work to copy; a simple player can ignore it and stays on the timeline, which is then not what the other listeners hear.

**The DJ's voice** is carried by whichever voice provider the station uses, so it needs that provider's browser library. A player of your own plays the music without it; use the iframe player where voice matters. The headless client above does this for you.

Be gentle: cached answers are cheap, but every request that reaches the station counts against a free hosting plan. Do not add made-up query strings, and stop asking while your page is hidden.

## What is not settled yet (UNKNOWN until a real run)

- Whether something in front of your station adds its own frame rule. Euno itself lets any site frame `/embed` (and no other page); a host or proxy may add a stricter header.
- How phones treat audio that starts inside a frame.

If the station has its bot check switched on, a player of your own on another website cannot join live voice (the music is unaffected). The iframe player is not affected.

## Sign your site's users in to the station

If you run the station and another website, people signed in there can be signed in to the station without a second password.

1. In the station's Admin, Settings, Advanced, open "Sign-in from your own website" and save a shared secret (32 characters or more). Give your website's server the same value. Never put it in a web page.
2. Your server makes a JSON Web Token signed with HS256 and that secret:

| Claim | Value |
|---|---|
| `iss`, `aud` | `euno`, `euno-api` (or the issuer and audience you saved there) |
| `sub` | your own id for the person |
| `role` | `admin`, `manager` (Music manager), `dj` or `listener` |
| `channels` | `"all"` |
| `iat`, `exp` | now, and when the sign-in should end (seconds) |

3. Send the person to `https://<station>/sign-in/sso#token=<the token>`. They press "Continue".

Their session ends at `exp` at the latest (and at the station's session lifetime). Make `exp` as short as suits you: until it passes, the same token works again.

## AI apps (MCP)

Turn on **AI control** in Admin, Settings, Modules. It shows the address to add in an AI app as a connector or MCP server: `https://your-station/mcp`. The app opens the station, you sign in and press Allow. The connection may do what your account may do; choose in the AI app which actions it asks you about. [What it cannot do](modules/README.md#ai-control-mcp).

- Streamable HTTP with one JSON answer per request, MCP revision 2026-07-28; apps that start with `initialize` (2025-11-25 and 2025-06-18) work too.
- OAuth 2.1 with PKCE (S256). Apps register themselves (`/api/modules/mcp/register`) or use a Client ID Metadata Document.
- What an app may do is what you ticked, cut down to what your role allows at that moment. Disconnect it on the same page, or in the Studio for your own. Changing or resetting your password disconnects your apps.
- If an app cannot connect because the station sits behind a proxy, set the public address in the module's settings.

## Adding music from a program

Turn on **Import** in Admin, Settings, Modules and make an access key there. A program sends it as `Authorization: Bearer <key>` to addresses under `https://your-station/api/modules/importers/v1`. Request and answer bodies are JSON; unknown fields are refused.

1. `GET limits`: the most files in one request, the largest file and the longest track.
2. `POST upload/start` with `{"files": [{"hash": "<SHA-256, lowercase hex>", "bytes": 123, "kind": "mp3"}]}` (`mp3` or `m4a`). Each file is answered `exists` (already in the Library, with its `trackId` when known), `upload` (with `uploadId`, `uploadUrl` and `contentType`) or `refused` (with a `reason`).
3. `PUT` the file to `uploadUrl` (when it starts with `/`, put the station's address in front) with the headers `content-type: <contentType>` and `if-none-match: *`. A 412 means an earlier try already stored it: carry on.
4. `POST upload/finish` with `{"items": [...]}`. Each item has `uploadId`, `title`, `artist`, `album`, `durationMs`, `bpm`, `energy`, `camelotKey`, `beatOffsetMs`, `integratedLufs` (each of the last five may be `null`), `cues` (`startMs`, `introMs`, `outroMs`, `endMs`, each may be `null`), `isJingle` and `allowLoopMix`. Each item is answered `added` (with its `trackId`) or `failed` (with a `reason`).
5. Playlists: `GET playlists`; `POST playlists` with `{"name", "mode", "interval", "weight", "jingleMode", "enabled"}`, where `mode` is `general`, `once_per_x_songs`, `once_per_x_minutes`, `sequential` or `fallback`; `POST playlists/tracks` with `{"id", "trackIds"}`.

## Webhooks

With the [Webhooks module](modules/README.md#webhooks-webhooks) on, the station can send a message to Discord or to your own service (Settings, Modules).

Events: `track.changed`, `show.started`, `show.ended`, `listener.milestone` (needs Listener figures) and `track.added`. Jingles are never sent.

Euno never looks for news on a timer: it looks after a request to the station, at most every 30 seconds (a setting). A quiet station sends news late.

Your own service gets a `POST` with this body:

```json
{ "id": "...", "event": "track.changed", "station": "Your station", "at": "2026-01-01T10:00:00.000Z", "data": { "title": "...", "artist": "..." } }
```

Check that it came from your station: `x-euno-signature` is `sha256=` followed by the hex HMAC-SHA256 of `<x-euno-timestamp>.<body>`, with the secret shown when you added the address.

Any `2xx` answer counts as delivered. Anything else, redirects included, is tried again: 4 tries in all, waiting about 1, 2 and 4 minutes or longer (settings), and never sooner than `Retry-After`. The same `id` comes each time.

- What is happening now is sent before "song added". A waiting "Now playing" is replaced by the next one and dropped after 5 minutes (setting). A test message carries `"test": true`.
