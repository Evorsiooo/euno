# Review: PR 103, Audio check and dead-air protection

Head `fbb7ce4`. 2026-12-22.

## Verdict: BLOCK (one finding)

## Blocker
- **B1. Choosing another input does nothing in Chromium.** The input is asked for with `deviceId: { ideal }`, which Chromium ignores: the default microphone is opened and the list jumps back to it. A DJ who picks a line input goes on air with the computer's own microphone. VERIFIED (Chromium with three fake inputs: `ideal` always opened the default, `exact` opened the chosen one). `app/features/studio/model/micChoice.ts`. Fix: ask with `exact`; if that input is gone, fall back to the default and show it. The browser test only checks what is asked for, so it passes.

## Warnings
- **W1.** The roadmap note on the ticked "Studio defaults" box still says the studio does not read dead air. Update it.
- **W2.** Opening Audio check during a show opens the microphone a second time. Fine in Chromium (VERIFIED, the live one stays open). On iPhone Safari this may stop the live microphone (UNKNOWN).
- **W3.** A microphone used by another program also says "Microphone access is off".
- **W4.** An admin can set "too low" above "too high" (they are not checked against each other).
- **W5.** The starting numbers are written twice (server and Studio), so they can drift.

## Checked, fine
- Dead air with real browser audio: a silent mic is muted after about 8 s, a tone is not, Unmute works, and it still works after a reload (Chromium). Safari is UNKNOWN.
- Settings saved earlier without the two new values still load.
- Audio check at 1280 and 375: same layout as the other Studio pages.

## Checks
- Typecheck and ESLint pass. Unit tests: 1223 passed, 1 skipped. Live, settings and layout specs: 133 passed (Chromium).
- Merges cleanly with main. CI: browser tests (Chromium, WebKit) still running.

## Roadmap, "Step 4" boxes
- "Dead-air protection with admin time, level and switch": can be ticked (not tried on phones or Safari).
- "Audio check ...": **not yet**. Needs B1, and the leveller and compressor are not built.
- "Shared blocks still missing": not yet (only the level meter is new).
