# PR 133: admin Playlists as a list with the open playlist beside it

Head dac99db8223c5ca8ad5a2c17102de470c13c2b89. Independent read-only review, 2026-12-22.

**Verdict: BLOCK.** Saving a rename can throw you onto a different playlist.

## Must fix (VERIFIED in Chromium)
On a computer, the first playlist opens by itself. Rename it so that it is no longer first in name order and press Save: the screen jumps to another playlist, with no "Saved." message. Cause: with nothing clicked, the screen shows "the first in the list", and the list is sorted by name. Keep hold of the playlist that is shown, and add a browser test for a rename.

## Warnings
1. "Saved." and save errors appear at the top of the form, but Save is pinned above it. Scrolled down, pressing Save seems to do nothing. After creating a playlist, "Saved." no longer shows at all.
2. On a phone the Delete and Save row scrolls away; on the reference it stays pinned.
3. At 768 px the two buttons stack and the pinned top of the playlist gets tall.
4. At 320 px the Up, Down and Remove buttons drop to a second line in each track row.

## Fine
- The list-beside-detail shape matches the reference Playlists screen.
- Switching playlist, New playlist and leaving by the menu all ask first when details are unsaved. Create and delete work.
- No sideways scrolling at 320, 375, 768 or 1280.
- Typecheck, lint, stylelint clean. Unit tests 1339 passed, 1 skipped. Playlists, layout and keyboard browser tests (Chromium) 204 passed. CI green including WebKit. Merges cleanly. No session links or reference-site name.

## Looked at
320, 375, 768 and 1280, light and dark: list, open playlist, search results, long name with unsaved changes, the leave question. Compared with the reference screen's code and styles (not rendered). Not tried on a real phone or Safari (UNKNOWN).
