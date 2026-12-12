# Review of PR 47: studio and admin research in the design guide

Independent read-only reviewer, 2026-12-12. Scope: section 10 of `docs/design-guide.md` and the pointer line in `docs/features.md`.

**Verdict: PASS.** No BLOCK findings; six small WARNs, all fixed in the PR.

**Sources checked (19 pages), VERIFIED:** Mixxx microphones, library and DJing chapters; Liquidsoap cookbook (`blank.strip`, 10 s); BUTT manual (-50 dB, reconnect, recording); PlayIt FAQ; AzuraCast streamers, playlists, song requests and the `ApiInterfaces.ts` permission list; LibreTime users, playout history, settings, dashboard; RadioDJ features and track types; DJ.Studio blog; StationPlaylist page (partly, see W1 to W3).
**Could not fetch:** the Fossery guide (third-party, labelled as such). **Not checked by the reviewer:** Rivendell, Serato, rekordbox, OBS, AzuraCast roles, users and scheduling pages, LibreTime calendar. These were read by the author on 2026-12-12 and stay unverified by a second reader.

**Findings (all fixed):** W1 SPL "cart wall" wording changed to cart slots; W2 a non-verbatim quote paraphrased; W3 SPL mic button no longer cited for ducking; W4 DJ.Studio sentence softened to "performance DJ software"; W5 LibreTime On Air light described as shown, not as a state guarantee; W6 question 3 now points to section 7 of `features.md`, since no Future list exists there.

**Other checks:** INFERRED and UNKNOWN labels used correctly; ranking not presented as measured; scope and roadmap unchanged (questions only); differences match `features.md` and ADR 0004. The line "no encoder server" is marked INFERRED and was not confirmed against ADR 0002 and 0003.
