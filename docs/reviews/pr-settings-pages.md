# Review: PR 100, Advanced, Studio defaults and Modules settings

Head `40584e2`. 2026-12-22.

## Verdict: BLOCK (one fix)

## Must fix
**B1. "Time a DJ has to reconnect" does nothing, and the real setting is elsewhere.**
The reconnect time that works today is `studioLease.defaultTtlSeconds` (the lease lifetime, used by the studio since PR 94). This PR adds a second number, `studioDefaults.disconnectGraceSeconds`, that nothing reads. An owner who changes it on Studio defaults changes nothing. The working one sits under Advanced, "Studio control", with another name.
VERIFIED (search and read).
Fix: keep one setting. Make Studio defaults edit the lease lifetime (or have the lease read the new one), and keep its allowed range.

## Warnings
- **W1.** `GET /api/admin/settings-form` builds 34 groups on each call: 8 to 21 ms on a development machine. Workers Free allows 10 ms of CPU per request. Not measured on Workers (UNKNOWN). Build it once and keep it.
- **W2.** ux-spec 6 asks for a "Save changes" that stays in view and a refusal that shows the allowed range. Here a value out of range only shows the general "check the details" message. VERIFIED (read).
- **W3.** Voice settings can be edited on two pages (Voice and Advanced). The last save wins. VERIFIED (probe).
- **W4.** Dead air and pad count are saved but not used yet, and the page does not say so. VERIFIED.

## Checked and fine (VERIFIED)
- The new read is admin only (401, 403 tested) and carries seed values and ranges, not saved values.
- Saving an untouched form keeps every group's values (test). Lists and request limits round-trip. Request limits keep their minimum of 5.
- Leaving with unsaved changes asks first, also after closing the group.
- Typecheck and ESLint pass. Unit tests: 1205 passed, 1 skipped. New and layout specs: 106 passed (Chromium). No merge conflict with main. CI: browser tests still running.

## Roadmap ticks
- "Studio defaults page...": **untick** until B1 is fixed.
- "Settings Modules page (UX7)": fine.
- "Advanced page...": rightly left open (no replay-jumping setting yet).

## After the review

B1 fixed: Studio defaults edits the studio lease lifetime; the second setting is removed. W1 fixed: the groups are described once per running instance. W2 partly fixed: a number out of range now names the range; the Save button does not stay in view. W4: the page says dead air and pads are not used yet. W3 left.
