# Phase 5: check of lyrics, listener figures, legal and webhooks (2026-12-23)

Read-only check of the code against the roadmap, features.md and ux-spec section 9, then use on the running Node host
(local database, stand-in file storage) with the modules on and off. Import and AI control are not covered here.

## Fixed in the same change

- A song taken off the air still handed its stored words to anyone who asked for them by its id.
- A play report for a period with no plays made an empty file. It now says "Nothing was played in this period."
  (ux-spec 9).
- Total listening hours (ATH) were only shown on screen, not exported. "Listening hours total" is now a file choice.

## Verified

- **Lyrics:** an uploaded LRC shows in Now playing with the current line marked. Gone when the module is off.
  TTML, lrclib.net lookups (against a stand-in) and the quality rule are covered by tests.
- **Listener figures:** one listening signal showed as 1 listening now, the peak, the hours and a region row. Only
  counts, region and hour offset are stored.
- **Legal:** taking the song on air off cut it; blocked countries were refused on now-playing, the running order and
  replays; a complaint with a counter-notice showed the restore dates; the copyright contact showed on Home; CSV and
  SoundExchange files downloaded.
- **Webhooks:** an address was added, shown shortened, and a private address refused. Sending, retries, signing and
  leaving jingles out are covered by tests.
- With these modules off their routes answer 404 and their parts are not drawn.

## Left as they are

- A listener in a blocked country sees "Could not load this. Try again." on Home. Errors are vague on purpose
  (ADR 0004), so this was not changed.
- A browser can keep showing the copyright contact for up to 5 minutes after the module is switched off (its cache).
- Not tried: the real lrclib.net, a real Discord channel, any real host.
- Outside these modules: during this check the Auto-DJ twice played one song twice in a row, in a three-song library,
  while modules were being switched. A later run of 65 items with no changes had no repeat. Cause unknown.
