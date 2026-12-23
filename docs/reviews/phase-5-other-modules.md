# Phase 5: check of lyrics, listener figures, legal, webhooks and AI control (2026-12-23)

Read-only check of the code against the roadmap, features.md and ux-spec section 9, then use on the running Node host
(local database, stand-in file storage) with the modules on and off. Import is not covered here. AI control was merged during the check and added to it.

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
- **AI control:** off, the endpoint and description documents answer 404. On, an app registered itself, was allowed on
  the Allow screen (the admin right starts unticked), got a token with its code once only, listed the tools, ran
  `check_radio` and made a playlist, which the Audit log shows as made by AI. The size limit, the redirect rule and the
  private-address block on reading an app's description now have tests. Not tried with a real AI app.
- With these modules off their routes answer 404 and their parts are not drawn.

## Left as they are

- A listener in a blocked country sees "Could not load this. Try again." on Home. Errors are vague on purpose
  (ADR 0004), so this was not changed.
- A browser can keep showing the copyright contact for up to 5 minutes after the module is switched off (its cache).
- Not tried: the real lrclib.net, a real Discord channel, any real host.
- Outside these modules: during this check the Auto-DJ twice played one song twice in a row, in a three-song library,
  while modules were being switched. A later run of 65 items with no changes had no repeat. Cause unknown.
