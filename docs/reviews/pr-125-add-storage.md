# PR 125: add storage from the Storage page

Head d5d58505cb7efcfa4b48a0e5589f1f01f788fa81. Independent read-only review, 2026-12-22.

**Verdict: BLOCK**, for two problems on the page. No blocking security problem found.

## Must fix (VERIFIED, rendered)
1. **The main storage's settings sit under the added storages.** "Take new uploads", "Stop uploading at", the number of storages and "Save changes" come after the last added storage with no heading, so they look like its fields. Someone turning off uploads there turns off the main storage. Put them inside the "Main storage" block.
2. **"How many more storages can be added" is wrong.** The number is the total allowed: with 5 added and 5 shown, no more can be added. Say "Most storages that can be added".

## Security: what was checked (VERIFIED by reading the code and tests)
- Add, change and remove need sign-in, the admin danger permission, a rate limit (an admin setting) and leave an audit entry with no secret in it.
- The secret key is sealed with AES-GCM and a random IV, never sent back, and not logged. Listing shows no address or key.
- Only https addresses without user, password or query are accepted. Endpoint, bucket and public address cannot be changed later.
- Removal is one statement and refused while any file or upload is on the storage.
- The session secret is filled in before the storage is built, on both hosts.

## Warnings
1. **Changing the session secret takes every file on an added storage off air** until each key is typed again. Public file addresses do not need the key, so playing could go on. (VERIFIED: such a storage is left out of the list, and addresses then fail.) One picture there also hides all pictures in that list.
2. **One extra database read and key opening for each address lookup**, also on public reads. The cost on the free plan's 10 ms limit is UNKNOWN. A short cache would do.
3. Server requests follow redirects, and private network addresses are accepted. Admin only.
4. A removal in the split second between an upload link being made and being noted could leave a note pointing at nothing (INFERRED).
5. With no main storage, the number of storages allowed cannot be changed on this page.

## Other checks
- Typecheck, lint, stylelint, database bundle check clean. Unit tests: 1337 passed, 1 skipped.
- Storage, settings, layout and keyboard browser tests (Chromium): 203 passed.
- CI: E2E chromium and webkit still running; the rest green.
- Merges cleanly with main. Commit authorship right. No session links or reference-site name in the diff.
- Not tried against a real storage account (UNKNOWN).

## Looked at
The page with a main and two added storages (one with an unreadable key and a very long name), and with none, at 320, 375, 768 and 1280, light and dark. Compared with the other settings pages and the reference panel's settings sections. No sideways scroll or cut-off text.
