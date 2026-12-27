# Review: PR 259, the Music manager role

Separate read-only review on 2026-12-27. **Verdict: pass** on the second round.

## First round: fail

- **Blocker (fixed):** a manager could list, create and delete upload access keys, admins' keys included, because those routes asked for `library:write`, which used to mean admin only. A key created through an outside-website sign-in would have outlived the session. The routes now ask for `admin:danger`; a test covers them.
- **Warnings (fixed):** app and doc texts that still listed three roles.

## Second round: pass

Read the fix and swept the other `library:write` and `schedule:write` routes (lyrics, reactions, pictures, settings reads, AI tools, Library, playlists, schedule): nothing else sensitive is opened to managers. Two code comments that still said "admin" were fixed afterwards.

## Checked by running

Admin-only routes refused to a manager; music routes refused to a DJ; manager screens in a browser; migration 0029 on libSQL and on local D1 (accounts and reset codes kept).

## Not checked

Real Cloudflare D1 or remote Turso; restoring a backup made before migration 0029; a new-file upload as a manager in the review run (done once while building); phone layout; live voice.

## Known limit

Going back to an older version after a manager account exists: the old version does not know the role and would not read that account.
