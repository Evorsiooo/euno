import { arePlayHoursValid } from "../core";
import { SqlPlaylistStore } from "../platform/adapters/playlists";
import { modeHasInterval, type PlaylistDraft, type PlaylistStore } from "../platform/contracts";
import { SETTINGS_GROUPS } from "../platform/settings";
import type { AppServices } from "./app";
import type { PlaylistRuntime, PlaylistLimits } from "./routes/playlists";

interface PlaylistDeps {
  readonly store: PlaylistStore;
  readonly settings: () => Promise<PlaylistLimits>;
  readonly newId: () => string;
  readonly now: () => number;
}

/** The smallest and largest X a "once per X" mode takes, from the admin's limits. */
function intervalRange(mode: PlaylistDraft["mode"], limits: PlaylistLimits): { readonly least: number; readonly most: number } {
  return mode === "once_per_x_songs" ? { least: 2, most: limits.maxOncePerSongs } : { least: 1, most: limits.maxOncePerMinutes };
}

/** The fallback is what plays when nothing else would, so it cannot be switched off or limited to hours. */
function withHours(draft: PlaylistDraft, limits: PlaylistLimits): PlaylistDraft | null {
  if (draft.hours != null && !arePlayHoursValid(draft.hours, limits.maxPlayWindows)) return null;
  return draft.mode === "fallback" ? { ...draft, enabled: true, hours: null } : draft;
}

/** Checks a draft against the admin's limits. Gives the cleaned draft, or null when it is not allowed. */
export function cleanDraft(draft: PlaylistDraft, limits: PlaylistLimits): PlaylistDraft | null {
  const name = draft.name.trim();
  if (name.length === 0 || name.length > limits.maxNameLength) return null;
  if (draft.weight < 1 || draft.weight > limits.maxWeight) return null;
  let interval: number | null = null;
  if (modeHasInterval(draft.mode)) {
    const { least, most } = intervalRange(draft.mode, limits);
    if (draft.interval === null || !Number.isInteger(draft.interval) || draft.interval < least || draft.interval > most) return null;
    interval = draft.interval;
  }
  return withHours({ ...draft, name, interval }, limits);
}

/** Builds the playlist runtime from its parts. Kept apart from the host wiring so tests can use fakes. */
export function makePlaylistRuntime(deps: PlaylistDeps): PlaylistRuntime {
  return {
    settings: deps.settings,
    async list() {
      const limits = await deps.settings();
      return { playlists: await deps.store.list(limits.maxPlaylists), limits };
    },
    async tracks(id, after) {
      const limits = await deps.settings();
      if ((await deps.store.get(id)) === null) return null;
      const rows = await deps.store.tracks(id, { ...(after === undefined ? {} : { after }), limit: limits.trackPageSize + 1 });
      return { tracks: rows.slice(0, limits.trackPageSize), more: rows.length > limits.trackPageSize };
    },
    async save(id, draft) {
      const limits = await deps.settings();
      const clean = cleanDraft(draft, limits);
      if (clean === null) return { result: "invalid" };
      if (id === null) {
        if ((await deps.store.count()) >= limits.maxPlaylists) return { result: "limit" };
        const made = deps.newId();
        const result = await deps.store.create(made, clean, deps.now());
        return result === "created" ? { result: "done", id: made } : { result: "fallback_taken" };
      }
      const result = await deps.store.update(id, clean);
      return result === "done" ? { result: "done", id } : { result };
    },
    delete: (id) => deps.store.delete(id),
    async addTracks(id, trackIds) {
      const limits = await deps.settings();
      if ((await deps.store.get(id)) === null) return { result: "not_found" };
      if (trackIds.length > limits.maxTracksPerChange) return { result: "invalid" };
      if ((await deps.store.trackTotal(id)) + trackIds.length > limits.maxTracksPerPlaylist) return { result: "limit" };
      return { result: "done", added: await deps.store.addTracks(id, trackIds) };
    },
    async removeTracks(id, trackIds) {
      const limits = await deps.settings();
      if (trackIds.length > limits.maxTracksPerChange) return "invalid";
      if ((await deps.store.get(id)) === null) return "not_found";
      await deps.store.removeTracks(id, trackIds);
      return "done";
    },
    async moveTrack(id, trackId, direction) {
      if ((await deps.store.get(id)) === null) return "not_found";
      return (await deps.store.moveTrack(id, trackId, direction)) ? "done" : "unchanged";
    },
  };
}

/** Wires playlists to the app's own database and settings. */
export function createPlaylistRuntime(services: AppServices): PlaylistRuntime {
  return makePlaylistRuntime({
    store: new SqlPlaylistStore(services.usage.database),
    settings: async () => {
      try {
        return (await services.settings?.get("playlists")) ?? SETTINGS_GROUPS.playlists.defaults;
      } catch {
        return SETTINGS_GROUPS.playlists.defaults;
      }
    },
    newId: () => crypto.randomUUID(),
    now: () => Date.now(),
  });
}
