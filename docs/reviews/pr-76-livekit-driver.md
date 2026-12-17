# Review: PR 76, Phase 4 step 3 LiveKit listener driver

Reviewer: independent, read-only. Head `b822131`. Date 2026-12-17.
Verdict: **PASS with warnings** (no blockers), once both E2E jobs finish green. At review time Typecheck/lint/styles, Unit tests and Build were green; E2E (chromium, webkit) were still running (UNKNOWN until done).

## Checked
- Diff (7 files): `drivers/index.ts`, `drivers/livekit.ts`, eslint exception, `package.json`/lock, roadmap line, `tests/app/liveKitDriver.test.ts`. Lint, typecheck, build green in CI. VERIFIED.
- **Licence of the new dependency:** `livekit-client` 2.26.3 is Apache-2.0. New transitive packages in the lock file: `@bufbuild/protobuf` (Apache-2.0 AND BSD-3-Clause), `@livekit/mutex` and `@livekit/protocol` (Apache-2.0), `jose`, `events`, `loglevel`, `machina`, `sdp`, `sdp-transform`, `typed-emitter`, `@types/*` (MIT), `webrtc-adapter` (BSD-3-Clause). All permissive and compatible with the project's FSL-1.1-MIT. VERIFIED (lock file `license` fields and the installed package.json).
- **Lazy loading:** the driver is only reached through a dynamic `import("./livekit")` and `import("livekit-client")`. A production build on this head has one JS chunk (`index-DdLaKqll.js`, 445.6 kB, 143.1 kB gzip) and no LiveKit chunk, because nothing in `app/` imports `loadListenerDriver` yet. So today the public player is unaffected. VERIFIED (build output, grep of `app/`).
- **Size when it is wired:** the whole library bundled and minified with esbuild is 627 kB, about 169 kB gzip (more than the whole current app). It only downloads when a LiveKit join arrives. VERIFIED (measured with esbuild on the installed package; the real Vite chunk may differ a little). Stations that never use LiveKit never pay it, provided the wiring keeps the dynamic import.
- **Lint exception:** `app/features/voice-listener/model/drivers/*.ts` may import `livekit-client`; everything else in `app/` stays blocked (the pattern is removed only for that glob, Hono patterns kept). VERIFIED by reading `eslint.config.mjs`. No firewall test proves that another folder is still refused; add one probe to `tests/architecture/firewall.test.ts` (W5).
- Driver behaviour vs LiveKit's own docs: `new Room()`, `room.connect(url, token)`, `RoomEvent.TrackSubscribed` with `track.attach()`, `RoomEvent.Disconnected`, `room.disconnect()` match the SDK README in the installed package. VERIFIED (README of 2.26.3). Nothing ran against a real LiveKit project (UNKNOWN, and the file says so).
- Nothing hardcoded; no user-facing text; no FTN mention or session link. VERIFIED (grep).

## Findings
**W1 (VERIFIED against the SDK README, lines 318 to 331): blocked audio is not handled.** LiveKit says autoplay can fail and then `RoomEvent.AudioPlaybackStatusChanged` fires, `Room.canPlaybackAudio` turns false, and `Room.startAudio()` must be called from a click or tap. The driver ignores all three, so the client can show "live" and count voice minutes while the browser plays nothing. The listener pressed Play earlier, but the join can arrive later (a show starts, a renewal, a switch), which is exactly when a browser may block it. Fix: listen for `AudioPlaybackStatusChanged`; when `canPlaybackAudio` is false call `startAudio()` on the next press (the player's Play button), or report a status the screen can show as "voice needs a tap". Add a test.

**W2 (VERIFIED by reading): a failed `connect` leaves the room object behind.** In the `catch` the code sets `wanted = false` and rethrows, but never calls `next.disconnect()`. A half-open connection attempt can keep running. The client calls `driver.disconnect()` afterwards, but `room` is still `null` there, so it does nothing. Fix: disconnect `next` in the catch, and test it.

**W3 (INFERRED): the voice volume is not the player's volume.** The remote audio elements are appended to `document.body` and play on their own; the Now playing volume slider only sets the master gain of the music graph. A listener who turns volume to 0 still hears the DJ. Decide (route the voice through the same gain, or set `element.volume` from the player's volume) and write it in the roadmap if left for later.

**W4 (VERIFIED by reading): `TrackUnsubscribed` calls `track.detach()` but keeps the element** in `attached` and in the page until the driver disconnects. Elements from tracks that come and go during one visit pile up. Remove the element when its track goes.

**W5 (minor):** add the firewall probe above; the test file for the driver has no cases for W1 to W4, no test that a second `connect` on one driver replaces the first, and no test that `loadListenerDriver` returns `null` for another `clientKind`.

**N1 (note): `loadLiveKitDriver` makes a new driver per call**, which is what the client's switch logic needs (old and new room at once). Fine.
**N2 (note, UNKNOWN):** that LiveKit audio plays on iOS Safari and in in-app browsers is untested; it belongs in the real-device list.

## Verdict
PASS with warnings. W1 matters most: without it a listener can sit on "live" with no sound. Fix W1 and W2 (small) before merge, or record them in the roadmap as open work with the real-account run.
