# Review: PR 111 (jingle pads on the Live page)

## Re-check at `2850241`: PASS

All three blocks and both warnings are fixed.

- CI unit tests, lint and build pass.
- Jingle addresses are looked up in one query per 90 tracks (test counts the queries).
- After a reload with no press, the mix is now built. VERIFIED in Chromium with a fake microphone (the old sequence built none).
- The "Listeners cannot hear the pads" notice shows whenever there is no mix or voice is not live. From code.
- Audio is resumed if the browser suspends it. UNKNOWN on a real iPhone.
- Typecheck, lint, DB bundle check pass. 1286 unit tests pass (1 skipped). Live page tests pass in Chromium (39). Merges cleanly with main.
- E2E Chromium and WebKit still running. Merge only once they are green.

## First review (history)


Head `81f41e9`. Independent, read-only.

**Verdict: BLOCK** (three issues).

### Block

1. **CI unit tests fail.** Main now has #108, whose test allows plain `fetch` only where no sign-in is needed; `usePads.ts` is not listed. VERIFIED (CI log, reproduced with main merged).
2. **The jingle list asks the database once per jingle.** A page is 50 tracks, so with about 45 or more jingles one request passes Cloudflare's free limit of 50 D1 queries, and the pads would not load. VERIFIED from code and [D1 limits](https://developers.cloudflare.com/d1/platform/limits/); not run on Cloudflare. Fix: look up all addresses in one query. Add a test that counts queries.
3. **Pads can be silent for listeners with no notice.** The screen shows "Playing" and "Listeners hear a jingle through your live voice".
   - After a page reload during a show, audio starts suspended, so the mix is never built. VERIFIED in Chromium: the context stays suspended after the mic opens.
   - The same when the mic is refused or unplugged (no mix exists). From code.
   - Fix: call `airMix.prime()` again after the mic opens (a second resume works in Chromium, VERIFIED), and show "Listeners cannot hear the pads right now" whenever there is no mix or voice is not live.

### Warnings

- The mic now goes to listeners through the browser's audio engine. If a phone suspends it mid-show (a call, a locked screen), the voice goes silent while the screen says live. INFERRED. Resume on state change, and try on a real iPhone.
- A pad press fetches the file before starting audio; call `prime()` first, for Safari. INFERRED.

### Checked

- Mute silences the mic only; ending the show stops pads; a voice provider switch sends copies of the mixed track. From code.
- Jingle file addresses go only to signed-in people with studio rights.
- Typecheck, lint, DB bundle check pass. 1275 unit tests pass on the branch alone (1 skipped). Live page tests pass in Chromium (39).
- CI: E2E Chromium and WebKit still running.
- UNKNOWN: Safari, phones, how it sounds.
