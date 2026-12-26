# Review: keys set up on the website (PR 240)

Independent read-only review, 2026-12-26. Verdict: PASS, no blockers. No secret was found in responses, the audit log, logs or browser code.

| Finding | Outcome |
|---|---|
| Wrong bot check keys could only be undone in the database | Fixed: `BOT_CHECK=off` on the host |
| Changing the session secret silently disables saved keys | Documented next to `SESSION_SECRET` |
| "Saved." vanished, a folded form hid a failure, unsaved voice edits were reset | Fixed |
| Typed addresses were not held to public networks on the Node host | Fixed: sign-in and voice calls use the guarded fetch |
| The LiveKit address could change while keeping the stored secret | Fixed: a new address needs the secret typed again |
| Texts still said keys go on the host | Fixed |
| A lone optional host value was imported as "set up" | Fixed |

Left as they are:

- Accounts signed in from outside cannot change sign-in or bot check settings (the form says so).
- Removing a voice service during a show does not close its open room.
- On Cloudflare another copy of the server can lag a change by up to `server.storageListCacheSeconds`, and requests in one copy share the refresh check, as settings reads already do.
- A host value changed after it was copied is ignored without a log line.
- No test drives a real host through a save and rebuild; it was checked by hand on the Node server.
