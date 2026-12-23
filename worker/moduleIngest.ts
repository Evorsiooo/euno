import type { ModuleIngest } from "../modules/serverTypes";
import { SqlUserStore } from "../platform/adapters/auth";
import { makePrincipal } from "../platform/contracts";
import { SETTINGS_GROUPS } from "../platform/settings";
import type { AppServices } from "./app";
import type { createAuditRuntime } from "./audit";
import type { UploadRuntime } from "./routes/libraryUpload";
import type { PlaylistRuntime } from "./routes/playlists";

/** The app's own upload and playlist rules, offered to a module that adds music (`ModuleIngest`). */
export function createModuleIngest(services: AppServices, upload: UploadRuntime | null, playlists: PlaylistRuntime, audit: ReturnType<typeof createAuditRuntime>): ModuleIngest {
  const users = new SqlUserStore(services.usage.database);
  return {
    async record(userId, action, target) {
      const principal = makePrincipal({ userId, role: "admin", channels: { kind: "all" }, issuedAtUtcMs: Date.now(), expiresAtUtcMs: Date.now() + 1 });
      await audit?.record(principal, { action, target });
    },
    isAdmin: async (userId) => (await users.findById(userId))?.role === "admin",
    isLocalAccount: async (userId) => (await users.findById(userId)) !== null,
    async limits() {
      const library = (await services.settings?.get("library")) ?? SETTINGS_GROUPS.library.defaults;
      const { maxFilesPerRequest, maxUploadBytes, maxTrackMs, maxTagLength } = library;
      return { maxFilesPerRequest, maxUploadBytes, maxTrackMs, maxTagLength, maxTracksPerChange: (await playlists.settings()).maxTracksPerChange };
    },
    start: async (userId, files) => (upload === null ? null : upload.start(userId, files)),
    finish: async (userId, items) => (upload === null ? null : upload.finish(userId, items)),
    playlists: async () => (await playlists.list()).playlists.map(({ id, name }) => ({ id, name })),
    createPlaylist: (draft) => playlists.save(null, draft),
    addTracks: (id, trackIds) => playlists.addTracks(id, trackIds),
  };
}
