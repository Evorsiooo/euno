# Writing a module

What the built-in modules do is listed in [../README.md](../README.md). This folder is a small working example that does not ship.

Copy this folder to `modules/<id>/` and change the id everywhere. Then add one line to `modules/server.ts` and one to `modules/client.ts`.

| File | Holds |
|---|---|
| `manifest.ts` | id, name, what it needs, which slots it fills |
| `server/index.ts` | tables (migrations), routes, settings group |
| `server/settings.ts` | every number an admin may tune, request limits included |
| `ui/index.ts` | loaders for the components that fill its slots |

Rules:
- Code outside `modules/` never imports a module. A module imports only what the lint rules allow.
- A module switched off answers "Not found" on all its routes and shows nothing. Its tables stay.
- Table names start with the module's id. Migration tags are `<id>/0001_name`; each module counts its own, so two modules never clash. Never edit a released migration.
- Where screens go is in [docs/ux-spec.md](../../docs/ux-spec.md) section 9.
- Delete data you keep for a limited time when you write (as the audit log does); there is no timer.
- A slot is told the track (`trackId`) or replay (`replayId`) it sits on, where the screen knows it. A route tells senders apart with `context.senderKey(request)`, which changes every day. A part with nothing to show draws an element with `data-module-empty`, and its heading is hidden with it.
- A module that needs to hear about something in the app (a track starting, a show ending) adds that to `ModuleContext` in `modules/serverTypes.ts`.
- A route that lets someone hear the station (a way into the voice room, say) is named in `listeningPaths`, so modules that refuse listeners are asked there too.
- To put a song on air a module uses `context.queue` (`requests` does): it never touches the Auto-DJ itself.
