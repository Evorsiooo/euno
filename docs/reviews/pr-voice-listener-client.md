# Review: listener voice client (PR 67, branch claude/phase4-listener-voice)

Read-only review against origin/main. Labels: VERIFIED (checked by reading code or running it), INFERRED (follows from the code, not run), UNKNOWN (needs a real run).

## Checks run

- `npm run typecheck`: clean. VERIFIED
- `npx eslint .`: clean. VERIFIED
- `vitest run tests/app/listenerVoiceClient.test.ts`: 10 of 10 pass. Whole suite: 857 pass, 1 skipped. VERIFIED
- Layer rules: `app/` and `platform/` import only the `core` index; lint passes. VERIFIED

## Verdict

BLOCK. Two real races and one wrong claim in the docs. The rest is WARN.

## BLOCK

1. **A second ask can run while a join is still connecting, and leak a connection.** INFERRED
   `refresh()` only skips when the status is `connecting`. A renewal (status `live`) or a retry (status `reconnecting`, `paused`, `off`) can be in the middle of `loadDriver` or `driver.connect`. Coming back to the tab then starts a second `ask` with the same generation. Both runs reach `useJoin`. If the second reads `this.current === null` before the first finishes, it connects the same room again and overwrites `current`. The first driver is never disconnected, so audio keeps playing and nothing owns it. The generation check does not help, because both runs share one generation. Fix: one ask at a time (a "busy" flag, or a new generation on every ask), and recheck after every `await`. No test covers it.

2. **`stop()` can leave the status wrong, and a late `useJoin` can still finish after stop.** VERIFIED by reading
   - `stop()` ends with an unconditional `setStatus("off")` after `await this.leave()`. In the hook, a change of `channelId`, `enabled` or `loadDriver` runs the old cleanup (`void client.stop()`) and then starts a new client at once. The new client reports `connecting`, then the old client's late `off` overwrites it on the shared `setStatus`. The listener sees `off` while the new client is connecting or live, until the next status change. Fix: ignore status calls from a client that has been stopped, or only report `off` if the generation is unchanged.
   - In `useJoin`, after `await previous.driver.disconnect()` there is no generation check. If `stop()` runs during that await, the run still sets `live`, calls `startBeat` and schedules an ask. The timers are harmless (they check the generation and send nothing), but the status goes back to `live` after `off`. Add a generation check after that await.

3. **The roadmap and hook comment say the status reads "reconnecting" until drivers exist. It does not.** VERIFIED by reading
   In `failed()`, a first failure keeps `connecting` (`this.status === "connecting" ? "connecting" : "reconnecting"`). With `NO_DRIVERS` the first join fails, so the status stays `connecting` forever. `reconnecting` only shows after a prior `off` or `paused`, or after `closedByItself`. Fix the code or fix the docs (`docs/roadmap.md`, `useListenerVoice.ts` comment). No test covers this path.

## WARN

4. **Two heartbeat chains are possible, which double-counts voice minutes.** INFERRED
   `beat` is up to 15 s in flight. If the connection closes by itself and reconnects inside that window (retry base is 3 s), `stopBeat()` and then `startBeat()` run. The old chain's `.finally` sees `beatTimer !== null` and `current !== null`, and calls `tick()` too. Two timers run; the older handle is lost, so one cannot be cleared by name. Each accepted beat counts `listenerHeartbeatMinutes` on the server. The server limit `voice.heartbeat` is 5 per 300 s, so a 60 s interval has no spare room: a second chain gets 429s. Fix: tie each chain to a token, not only to the generation.

5. **Heartbeat interval and server minutes are two separate settings with no link.** VERIFIED
   The server adds `listenerHeartbeatMinutes` (default 1) per beat; the client interval is `listenerVoice.heartbeatIntervalMs` (default 60 s). If the admin changes one, usage is over- or under-counted. The comment in `core/station/defaults.ts` ("the server counts one minute for each accepted signal") states a fixed fact that is really a setting. Say so in the comment, or derive one from the other.

6. **Renewal can loop fast.** INFERRED
   `scheduleAsk(max(retryBaseMs, expiry - now - renewBefore))`. If the browser clock is off, or the join lives less than `renewBeforeExpiryMs`, the wait is the retry base (3 s) forever. Each ask also counts join usage (`listenerJoinMinutes`) on the server. It would hit the `voice.listen` limit (5 per 120 s) and back off only through the failure path. Use a larger floor (a setting), or use the server's remaining lifetime instead of the absolute time. Also, a delay above about 24.8 days overflows `setTimeout` (low risk).

7. **A flapping connection never backs off.** INFERRED
   `closedByItself` sets `failures = 0`, so a driver that connects and drops at once retries every ~base seconds, and every cycle is a `listen` call. Keep the failure count until the connection has been up for some time.

8. **The test name "never faster than the base" is false.** VERIFIED
   `retryDelay` multiplies by `0.5 + random/2`, so the real minimum is half the base. The test passes only because `random` is fixed at 1. Rename the test or change the jitter, and add a case with `random = 0`.

9. **Hardcoded numbers in `settings.ts` and the client.** VERIFIED
   `settings.ts` clamps use 1_000, 1 and 0, which differ from the group's real ranges (10_000, 100, 5_000), so two sets of limits exist. The `20` cap on the doubling exponent and the `0.5` jitter are in the client. AGENTS.md says tuning numbers are admin settings. Derive the minimums from the group definition, or move them to `core/station/defaults.ts` with the others.

10. **Docs overclaim.** VERIFIED
    - Roadmap: "`useListenerVoice` runs it for the player". Nothing in `app/` imports the hook (only its own file), so it is not wired yet. Say "not yet used by the player".
    - Hook comment: "when the page closes it leaves". There is no `pagehide` handler. React cleanup does not run on tab close; the beats just stop. Fix the wording or add the handler.
    - `loadDriver` is in the effect dependencies. A caller passing an inline function reconnects on every render. Document it or hold it in a ref.

11. **No server-side test that `listenerVoice` is in the public read.** INFERRED
    The route filters groups by audience, so it should be there, but no test names `listenerVoice` outside the client test. Add one case to the existing settings route test.

12. **`refresh()` does nothing during the first `connecting` backoff.** VERIFIED
    After a first failure the status stays `connecting`, so a tab returning to the foreground does not retry early. Linked to item 3.

## Checked and found fine

- After `stop()`, a late `listen` answer is dropped (generation check plus abort); test covers it. VERIFIED
- After `stop()` or an `off`/`paused` answer, `leave()` clears the heartbeat timer; no beat is sent after leave. VERIFIED
- A failed renewal keeps the working connection and its status. VERIFIED
- A provider switch connects the new room first, then leaves the old one; a failed new connect keeps the old one. VERIFIED (tests)
- The `request time limit` is read from the station settings, not hardcoded. VERIFIED
- No user-facing text is added; statuses are internal values. VERIFIED
- The public settings read has the values it needs; the client falls back to the seeds when a value is missing or out of range. VERIFIED
- UNKNOWN: whether a provider drops the connection when its token runs out; the cost of every listener asking once a minute while no show is live (already listed in the roadmap).
