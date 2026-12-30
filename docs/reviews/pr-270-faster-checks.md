# PR 270: checks under ten minutes

Independent review, 2026-12-30.

**First verdict: BLOCK**, fixed in `c681be88`, then **PASS**.

- `--deal` could silently skip a future test whose title Playwright's test list cannot match (holding "›", a trailing space or a new line). It now stops unless Playwright lists exactly the hand it was given.
- The skip on `main` only saw two-parent merges, so squash merges were tested again. It now finds the pull request of the pushed commit.

Accepted, not fixed:

- A passing run made while the pull request pointed at another base branch could count.
- The sound-timing tests and the dialog focus tests may try three times, so a fault that shows only now and then can pass.
- Two quick merges can publish releases out of order.

After the review: the browser jobs moved into Playwright's image (a browser install once took 15 minutes and ran out of time), and each machine went back to two tests at a time, with five WebKit machines, because three made WebKit timing tests fail there.

Run times, start of run to last job: about 8 minutes, against 13 to 20 before. The skip on `main` can only be seen on a real merge.
