# @euno/client

A small TypeScript library for reading and playing a Euno station from your own website or app.

It is not published to a package registry. In this repository, run `npm run build:client` and copy the folder `dist/sdk/` to your website. It holds plain browser modules, with TypeScript declarations beside them (`index.d.ts`, `player.d.ts`, `types/`). The declarations are written for a bundler (TypeScript `moduleResolution: "bundler"`).

How to use it, what your station must allow, and what is untested: [INTEGRATING.md](../../INTEGRATING.md#the-headless-client).

## `createEunoClient(options)` (`index.js`)

Reads a station. Works in browsers and in Node.

| Option | Meaning |
|---|---|
| `baseUrl` | your station's address (required) |
| `channelId` | defaults to `default`, the only channel today |
| `timeoutMs` | time limit per request, 8,000 by default |
| `minTimeoutMs` | smallest accepted time limit, 500 by default |
| `clockSamples` | clock readings per `syncClock()`, 3 by default |
| `maxClockRttMs` | slower clock readings are ignored |
| `fetchImpl` | your own `fetch` |

| Method | Reads |
|---|---|
| `getNowPlaying()` | what is on air |
| `getSchedule()` | coming shows |
| `getRecentHistory()` | last tracks played |
| `getReplays(before?)`, `getReplay(id)` | published replays; `before` is the `next` of the previous answer |
| `getStationSettings()` | the station's playback and sound settings |
| `getClock()`, `syncClock()` | server time; `syncClock` gives the best offset or `null` |
| `getHealth()` | whether the station answers (one answer for the whole station; `channelId` does not apply) |

Each takes an optional `AbortSignal` as its last argument. A failure throws `EunoClientError` with `code` (`TIMEOUT`, `ABORTED`, `NETWORK`, `HTTP`, `INVALID_RESPONSE`) and `status` (or `null`). The exception is `syncClock`, which skips failed readings.

## `createEunoPlayer(options)` (`player.js`)

The station's own player without its screens. Browser only.

Options: `baseUrl`, `channelId`, `voice` (play the DJ's voice, on by default) and `fetchImpl`.

| Method | Does |
|---|---|
| `play()` | starts sound; call it from a click or tap |
| `pause()`, `setVolume(0..1)`, `destroy()` | stop, set the volume, release everything |
| `getState()`, `subscribe(listener)` | read the state; `subscribe` returns a function that stops it |
| `resumeVoice()` | call from a click when `voiceBlocked` is true |
| `confirmListening()` | answer when `idlePrompt` is true ("still there?") |

The state holds `status`, `wantsPlay`, `track`, `next`, `live`, `voice`, `voiceBlocked` and `idlePrompt`.
