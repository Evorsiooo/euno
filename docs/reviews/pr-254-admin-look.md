# Review: PR 254, admin styling, guides beside fields, use of space

Independent, read-only reviewer with no writer chat history. It read the diff and drove the built app at 375 to 1920 px.

- **First round: FAIL** at 76b0875 (VERIFIED). Blocker: on Advanced, "How to set this up" showed nothing until a service was opened. Warnings: the Storage and Voice guides hid their steps the same way; an opened card jumped to a new row; two dividers were lost; a focused invalid field looked valid; side-menu text ignored a station's own text colour; the off switch was nearly invisible; some boxes stretched across the window; setup.md contradicted itself; several docs still described the old design.
- **Second round: PASS** at acbf5d1 (VERIFIED). All of the above fixed. Opening a guide still makes room beside the fields, which is what was asked for.
- **After the second round:** top padding under one restored divider, a width cap on one section and a code comment (not re-reviewed).

Known limits: input outlines are below 3:1 contrast, as in the reference panel; in Add storage the first note is tall and leaves a gap before the next step.

Not looked at: installing from Admin once set up, the live desk during a broadcast, screen readers, Safari, Firefox, real phones, public pages. Unit, lint and browser tests run in CI.
