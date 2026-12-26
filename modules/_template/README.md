# Writing a module

What the built-in modules do is listed in [../README.md](../README.md). This folder is a small working example that does not ship.

Copy this folder to `modules/<id>/` and change the id everywhere. The build finds it: no list to edit. [What a module can and cannot do](../README.md#what-a-module-can-and-cannot-do) is for station owners; the rules below are for you.

| File | Holds |
|---|---|
| `manifest.ts` | id, name, which modules and which slots, and what it asks the app for. Plain fixed values only |
| `server/index.ts` | tables (migrations), routes, settings group. Its default export is the module |
| `server/settings.ts` | every number an admin may tune, request limits included |
| `ui/index.ts` | loaders for the components that fill its slots. Also a default export |

In the manifest:

| Field | Ask for |
|---|---|
| `needs` | `library.read`, `library.add`, `library.off_air`, `queue`, `voice`, `people.names`, `people.act`. Anything on `ModuleContext` you did not ask for throws |
| `connects` | the host names your server part fetches with `context.fetchPublic` (HTTPS, redirects not followed), or `*` for addresses an admin types |
| `appCalls` | the app's own routes your screens call |

Ask for as little as works: the admin sees the list.

Rules:
- `npm run check:modules` (part of every build) refuses other packages than `react` and `zod`, host globals, `fetch` in the server part, SQL naming other tables, and ways of drawing outside your own place.
- Every table and index you create, and every table you write, starts with the module's id (`-` as `_`).
- Routes are made with `defineRoute` and returned as made. They get no host bindings and no cookie.
- Code outside `modules/` never imports a module. A module imports only what the lint rules allow.
- A module switched off answers "Not found" on all its routes and shows nothing. Its tables stay.
- Migration tags are `<id>/0001_name`; each module counts its own, so two modules never clash. Never edit a released migration.
- Where screens go is in [docs/ux-spec.md](../../docs/ux-spec.md) section 9.
- Delete data you keep for a limited time when you write (as the audit log does); there is no timer.
- A slot is told the track (`trackId`) or replay (`replayId`) it sits on, where the screen knows it. A route tells senders apart with `context.senderKey(request)`, which changes every day. A part with nothing to show draws an element with `data-module-empty`, and its heading is hidden with it.
- A module that needs to hear about something in the app (a track starting, a show ending) adds that to `ModuleContext` in `modules/serverTypes.ts`.
- A route that lets someone hear the station (a way into the voice room, say) is named in `listeningPaths`, so modules that refuse listeners are asked there too.
- To put a song on air a module uses `context.queue` (`requests` does): it never touches the Auto-DJ itself.
