# Review: screen layout rules (PR 267)

Independent read-only review from screenshots at 2518x1281, 1366x768 and 375 wide, as a first-time user, against the owner's points of 2026-12-27.

First pass: **not ready**.

| Point | First pass | Now |
| --- | --- | --- |
| Screens use the width | Fail: several pages stopped halfway | Grids and lists fill it. Pages with only a few settings (Station, Homepage, Studio defaults) keep normal-width columns: fields are not stretched. Owner not asked. |
| Password in a popup | Pass | |
| Nothing after a growing list | Fail on Listeners | Fixed |
| Page actions in the page | Pass | |
| No line cuts a section | Pass, one leftover on storage cards | Fixed |
| Switches and ticks on the left | Pass | |
| Guide never squishes fields | Fail: Voice fields were one letter wide on a laptop | Fixed; goes by the room the block has |
| Overview | Fail on a laptop | Fixed |
| Your settings | Pass | |

Code findings, all fixed: several password popups could open at once; "Saved." was lost after a sensitive save; closing the popup during a request looked like a cancel; a thrown error left it stuck; `docs/setup.md` still described the old password box. No security fault found: the server still checks the password.

The fixes were checked by the builder in new screenshots and tests, not by a second reviewer pass.

Not seen by the reviewer: Backups, the popups for connections and modules, most empty and long-list states.
Not checked: real phones, Safari by eye.
