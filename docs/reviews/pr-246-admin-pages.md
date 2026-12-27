# Review: PR 246, admin pages made clear (testing notes 20 to 31)

Independent read-only reviewer, 2026-12-26 and 2026-12-27. It built the Node host, drove the screens in Chromium (light and dark, 375 and 1440 px, admin, DJ and listener) and read the server changes.

## First pass: FAIL

- **Block:** any account could reserve profile picture uploads without sending a file, and each reservation counts toward the storage cap, so one listener could fill the station's storage. **Fixed:** at most `images.openProfileUploads` (3) open per account, run-out ones are dropped with their files.
- **Should fix, all fixed:** the name field looked unsaved after saving; the name rules were not told; "Your plans" was still a check list, not cards, and pointed to a section that no longer exists; choosing your own light or dark wiped the unsaved Appearance preview.

## Second pass (c077af4): PASS

- **Should fix, fixed after this pass:** the limit counted first and added second, so many requests sent together could all pass. It is now one statement, with a test that sends seven at once.
- **Notes left as they are:** an account that reserves three pictures and never returns keeps about 3 MB reserved until the storage sweep exists to run (the sweeper is not called by any host; this is older than this PR); after three failed picture uploads the message is only "Could not save" until the links run out; an admin cannot remove another person's picture short of deleting the account (pictures of listeners are shown only to admins); on a short phone the account buttons are below the fold of the menu.

## Not checked

Cloudflare, D1 or a real S3 bucket; real phones; Safari (WebKit browser tests run in CI).
