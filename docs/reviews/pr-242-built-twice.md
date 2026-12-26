# PR 242: one shared block for each thing built twice

Testing note 19 (a to g). Reviewed 2026-12-26 by a fresh read-only reviewer, in three rounds.

**Verdict: PASS**

## Found and fixed

- VERIFIED: hand-written "Show more", loading rows, empty lines and "Could not load" lines were left in several modules and screens.
- VERIFIED: the reports "Show more" read "Loading" while a report was being marked.
- VERIFIED: a one-click reload in a module slot could have stopped playback or a broadcast. It now only says to reload.
- VERIFIED: full-size boxes sat inside sections and panes.
- VERIFIED: the roadmap had the delete button styles the wrong way round.

## Accepted

- VERIFIED: placeholders shaped like their content (Home, Overview, queue, pads, replays, embed) are still drawn by hand.
- VERIFIED: two "Remove" buttons are still plain (importer keys, co-host panel).
- VERIFIED: some box titles end with a full stop and some do not.

## Not checked

- UNKNOWN: how a screen reader announces the moved "Saved." messages.
