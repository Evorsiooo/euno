# PR 274: WebKit tests that failed at random

Date: 2026-12-30. Test files only; no product code, no test skipped or removed.

## Causes, found by repeating the tests in CI's WebKit

| Test | Cause | Fix |
| --- | --- | --- |
| Idle question | Its sound file had no sound in it. WebKit stops such a file at once, so the player showed "paused". | A real 40 s silent file. |
| Failing media file | It watched for "recovering", which was gone once the next track took over at 2.5 s. | The next track waits 60 s in this case only. |
| Back to live, module screens, sound from another address, bar presses | Linux WebKit sometimes hands the mouse-down or release to `<html>` while `elementFromPoint` names the button. The click then never reaches the button. | `e2e/press.ts` presses again in that exact case only, in WebKit only. |
| Headphones pulled out | The stand-in on `navigator.mediaDevices` could be dropped by WebKit (inferred: 5 of 60 failed without holding the object, 0 of 200 with it). | The test holds the object. |

Not covered here: the dialog focus tests under heavy load keep their two retries. Real Safari is not tested.

## Independent review (separate read-only agent)

Verdict: PASS, no coverage lost.

- Medium, fixed: the first `press()` could repeat a press whose button had moved. It now checks the control was still under the pointer.
- Medium, fixed: "Turn on voice", chat reports and dialog buttons now use `press()` too.
- Low, fixed: no longer retries on other errors, and only in WebKit.
- Low, noted: whether the browser or the page's layering is at fault is not proven; real Safari is untested.
