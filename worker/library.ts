import { logError } from "./http/log";
import { SqlLibraryStore } from "../platform/adapters/library";
import { SqlPlaylistStore } from "../platform/adapters/playlists";
import { type LibraryStore, type ObjectStorage, type PlaylistStore, type Track, type TrackCues, type TrackEdit } from "../platform/contracts";
import { SETTINGS_GROUPS } from "../platform/settings";
import type { AppServices } from "./app";
import { lookUpAlbum } from "./catalogLookup";
import type { PictureService } from "./images";
import type { LibraryRuntime } from "./routes/library";

interface LibraryDeps {
  readonly store: LibraryStore;
  /** Null when no object storage is set up: tracks can be edited but their audio cannot be removed. */
  readonly storage: ObjectStorage | null;
  readonly settings: () => Promise<{ readonly listPageSize: number; readonly maxTagLength: number; readonly maxBulkTracks: number; readonly searchMaxLength: number; readonly uploadLinkSeconds: number }>;
  readonly log: (detail: string) => void;
  /** Takes away the cover pictures of removed tracks. Null when no storage is set up. */
  readonly pictures: Pick<PictureService, "removeMany" | "urls"> | null;
  /** For the Playlists column. */
  readonly playlists: Pick<PlaylistStore, "namesForTracks" | "inJingleMode">;
  readonly now: () => number;
}

/** The set cue points, in order, must not go backwards and must fit inside the track. */
export function cuesAreValid(cues: TrackCues, durationMs: number): boolean {
  const set = [cues.startMs, cues.introMs, cues.outroMs, cues.endMs].filter((value): value is number => value !== null);
  const whole = set.every((value) => Number.isInteger(value) && value >= 0 && value <= durationMs);
  return whole && set.every((value, index) => index === 0 || value >= (set[index - 1] ?? 0));
}

/** Builds the Library runtime from its parts. Kept apart from the host wiring so tests can use fakes. */
export function makeLibraryRuntime(deps: LibraryDeps): LibraryRuntime {
  return {
    settings: deps.settings,
    async list(query) {
      const { listPageSize } = await deps.settings();
      const rows = await deps.store.list({ ...query, limit: listPageSize + 1 });
      return { tracks: rows.slice(0, listPageSize), more: rows.length > listPageSize };
    },
    async edit(id: string, edit: TrackEdit) {
      const { maxTagLength } = await deps.settings();
      const tagsFit = [edit.title, edit.artist, edit.album].every((tag) => tag.length <= maxTagLength);
      if (edit.title.trim().length === 0 || !tagsFit) return "invalid";
      const track: Track | null = await deps.store.get(id);
      if (track === null) return "not_found";
      if (!cuesAreValid(edit.cues, track.durationMs)) return "invalid";
      const done = await deps.store.edit(id, {
        ...edit,
        title: edit.title.trim(),
        artist: edit.artist.trim(),
        album: edit.album.trim(),
      });
      return done ? "done" : "not_found";
    },
    putBack: (id: string) => deps.store.setBlocked(id, false),
    async audioUrl(id: string) {
      const audio = await deps.store.audioOf(id);
      if (audio === null) return "not_found";
      if (deps.storage === null) return "unavailable";
      try {
        await deps.storage.refresh?.([audio.targetId]);
        return { url: deps.storage.getPublicUrl(audio.targetId, audio.objectKey) };
      } catch (error) {
        deps.log(`library: no address for stored audio: ${error instanceof Error ? error.message : "unknown_error"}`);
        return "unavailable";
      }
    },
    track: (id: string) => deps.store.get(id),
    hidden: async (track: Track) => track.isJingle || (await deps.playlists.inJingleMode(track.id)),
    async audioUrls(ids: readonly string[]) {
      const urls = new Map<string, string>();
      if (deps.storage === null) return urls;
      const found = await deps.store.audioOfMany(ids);
      await deps.storage.refresh?.([...found.values()].map((audio) => audio.targetId));
      for (const [id, audio] of found) {
        try {
          urls.set(id, deps.storage.getPublicUrl(audio.targetId, audio.objectKey));
        } catch (error) {
          deps.log(`library: no address for stored audio: ${error instanceof Error ? error.message : "unknown_error"}`);
        }
      }
      return urls;
    },
    async usedBy(ids: readonly string[]) {
      // Yesterday's date: the station's own date is never further behind than that.
      const from = new Date(deps.now() - 86_400_000).toISOString().slice(0, 10);
      const [playlists, scheduled] = await Promise.all([deps.playlists.namesForTracks(ids), deps.store.scheduled(ids, from)]);
      return { playlists, scheduled };
    },
    async coverUrls(ids: readonly string[]) {
      return (await deps.pictures?.urls("track_cover", ids)) ?? new Map();
    },
    async remove(ids: readonly string[]) {
      // A retry waits until no upload link made before the delete can still write the same file.
      const now = deps.now();
      const unused = await deps.store.remove(ids, now, now + (await deps.settings()).uploadLinkSeconds * 1_000);
      // Covers first: audio that is not removed here is tried again later, a cover is not.
      await deps.pictures?.removeMany("track_cover", ids);
      const gone: string[] = [];
      for (const object of unused) {
        if (deps.storage === null) continue;
        try {
          await deps.storage.delete(object.targetId, object.objectKey);
          gone.push(object.storedObjectId);
        } catch (error) {
          // The track is already gone; the clean-up sweep tries the audio again.
          deps.log(`library: could not remove stored audio: ${error instanceof Error ? error.message : "unknown_error"}`);
        }
      }
      await deps.store.forgetObjects(gone);
    },
  };
}

/** Wires the Library to the app's own database, settings and object storage. */
export function createLibraryRuntime(services: AppServices, pictures: LibraryDeps["pictures"], log: (detail: string) => void = (detail) => logError("library_error", detail)): LibraryRuntime {
  const settings = async () => {
    try {
      return (await services.settings?.get("library")) ?? SETTINGS_GROUPS.library.defaults;
    } catch {
      return SETTINGS_GROUPS.library.defaults;
    }
  };
  const runtime = makeLibraryRuntime({
    store: new SqlLibraryStore(services.usage.database),
    playlists: new SqlPlaylistStore(services.usage.database),
    now: () => Date.now(),
    storage: services.storage ?? null,
    pictures,
    settings,
    log,
  });
  return { ...runtime, lookUpAlbum: (title, artist) => lookUpAlbum({ settings, log, fetch: (url, init) => fetch(url, init) }, title, artist) };
}
