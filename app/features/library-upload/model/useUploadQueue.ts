import { setPicture } from "../../../entities/picture/picture";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { field } from "../../../entities/session/json";
import { makePrepare } from "./browserPrepare";
import { convertToM4a } from "./convert";
import { createBrowserPreparePool, type PrepareSettings } from "./prepare";
import { UploadQueue } from "./queue";
import type { FileRow, UploadLimits } from "./types";
import { putBytes, uploadApi } from "./uploadApi";
import type { ImportLimits } from "./playlistImport";
import { ImportBook } from "./importBook";
import { addAndWait, type AddOne } from "./addAndWait";
import { albumLookup } from "./catalog";
import { DEFAULT_PREPARE_ANALYSIS_OPTIONS } from "../../../../core";
import { sessionFetch } from "../../../entities/session/sessionFetch";

/** The admin numbers this flow reads. Until they arrive (or if they cannot be read) these cautious values are used. */
/** Equal to the seeds of the admin groups `prepare` and `library` (a test keeps them equal), so a page that cannot read the settings behaves like a fresh install. */
export const UPLOAD_FALLBACK: { prepare: PrepareSettings; batch: number; maxTagLength: number; requestSeconds: number; stallSeconds: number; catalogLookup: boolean; importLimits: ImportLimits } = {
  prepare: { ...DEFAULT_PREPARE_ANALYSIS_OPTIONS, parallelJobs: 2, jobTimeoutSeconds: 120, maxTrackSeconds: 900, decodeSampleRate: 44_100, convertBitrateKbps: 192 },
  batch: 5,
  maxTagLength: 200,
  requestSeconds: 60,
  stallSeconds: 60,
  catalogLookup: false,
  importLimits: { maxFileBytes: 1_000_000, maxEntries: 2_000, maxTracksPerChange: 50, maxNameLength: 100 },
};

const num = (value: unknown): number | undefined => (typeof value === "number" && Number.isFinite(value) ? value : undefined);

async function readGroup(key: string): Promise<unknown> {
  try {
    const response = await sessionFetch(`/api/admin/settings/${key}`, { credentials: "same-origin" });
    return response.ok ? field(await response.json().catch(() => null), "settings") : undefined;
  } catch {
    return undefined;
  }
}

function importLimitsOf(library: unknown, playlists: unknown): ImportLimits {
  const d = UPLOAD_FALLBACK.importLimits;
  return {
    maxFileBytes: num(field(library, "maxImportFileBytes")) ?? d.maxFileBytes,
    maxEntries: num(field(library, "maxImportEntries")) ?? d.maxEntries,
    maxTracksPerChange: num(field(playlists, "maxTracksPerChange")) ?? d.maxTracksPerChange,
    maxNameLength: num(field(playlists, "maxNameLength")) ?? d.maxNameLength,
  };
}

/** Reads the `prepare` and `library` settings once, before the first file is added; every round then asks for the latest read. */
async function readSettings(): Promise<typeof UPLOAD_FALLBACK> {
  const [prepare, library, playlists] = await Promise.all([readGroup("prepare"), readGroup("library"), readGroup("playlists")]);
  const merged: Record<string, unknown> = { ...UPLOAD_FALLBACK.prepare };
  if (typeof prepare === "object" && prepare !== null) {
    for (const key of Object.keys(UPLOAD_FALLBACK.prepare)) {
      const value = num((prepare as Record<string, unknown>)[key]);
      if (value !== undefined) merged[key] = value;
    }
  }
  return {
    prepare: merged as unknown as PrepareSettings,
    batch: num(field(library, "maxFilesPerRequest")) ?? UPLOAD_FALLBACK.batch,
    maxTagLength: num(field(library, "maxTagLength")) ?? UPLOAD_FALLBACK.maxTagLength,
    requestSeconds: num(field(library, "uploadRequestSeconds")) ?? UPLOAD_FALLBACK.requestSeconds,
    stallSeconds: num(field(library, "uploadStallSeconds")) ?? UPLOAD_FALLBACK.stallSeconds,
    catalogLookup: field(library, "catalogLookup") === true,
    importLimits: importLimitsOf(library, playlists),
  };
}

/**
 * The upload queue for the Add tracks panel: one queue per screen, stopped when the screen is left. `onAdded` runs after tracks
 * were added (the Library refreshes its table). Returns the rows and the actions the panel needs.
 */
export function useUploadQueue(onAdded: () => void): {
  readonly rows: readonly FileRow[];
  /** A playlist file is being brought in. */
  readonly importing: boolean;
  /** Files are on their way or a playlist is being brought in: leaving now would lose some of it. */
  readonly busy: boolean;
  /** One short report (a few lines) per playlist file that was brought in. */
  readonly reports: readonly (readonly string[])[];
  readonly add: (files: readonly File[]) => void;
  /** Adds one file and waits for how it ended; the row is dropped then, so a long run keeps no audio in memory. */
  readonly addOne: AddOne;
  readonly retry: (id: string) => void;
  readonly retryAll: () => void;
  readonly cancel: () => void;
  readonly clear: () => void;
} {
  const [reports, setReports] = useState<readonly (readonly string[])[]>([]);
  const [importing, setImporting] = useState(false);
  const settings = useRef(UPLOAD_FALLBACK);
  const onAddedRef = useRef(onAdded);
  onAddedRef.current = onAdded;
  const queue = useMemo(() => {
    const pool = createBrowserPreparePool(() => settings.current.prepare);
    const created = new UploadQueue({
      prepare: makePrepare(
        pool,
        () => settings.current.maxTagLength,
        (file) => convertToM4a(file, settings.current.prepare),
        albumLookup(() => settings.current.catalogLookup),
      ),
      api: uploadApi,
      put: putBytes,
      limits: (): UploadLimits => ({ batch: settings.current.batch, parallel: settings.current.prepare.parallelJobs, requestSeconds: settings.current.requestSeconds, stallSeconds: settings.current.stallSeconds }),
      newId: () => crypto.randomUUID(),
      onAdded: () => onAddedRef.current(),
      setCover: (trackId, cover, signal) => setPicture("track_cover", trackId, cover, signal),
    });
    return { queue: created };
  }, []);

  useEffect(() => {
    let live = true;
    void readSettings().then((value) => {
      if (live) settings.current = value;
    });
    return () => {
      live = false;
      queue.queue.cancel();
    };
  }, [queue]);

  // Leaving the page while files are on their way asks first.
  useEffect(() => {
    const ask = (event: BeforeUnloadEvent) => {
      if (queue.queue.isBusy()) event.preventDefault();
    };
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [queue]);

  const book = useMemo(
    () =>
      new ImportBook({
        rows: () => queue.queue.getSnapshot(),
        trackIdOf: (id) => queue.queue.trackIdOf(id),
        limits: () => settings.current.importLimits,
        send,
        // A report means a playlist was made or filled, so the table's Playlists column is out of date.
        report: (lines) => {
          setReports((now) => [...now, lines]);
          onAddedRef.current();
        },
        working: setImporting,
      }),
    [queue],
  );
  useEffect(() => queue.queue.subscribe(() => book.check()), [queue, book]);

  const rows = useSyncExternalStore(queue.queue.subscribe, queue.queue.getSnapshot);
  return {
    rows,
    importing,
    busy: importing || rows.some((row) => row.status !== "done" && row.status !== "failed"),
    reports,
    add: (files) => {
      const isPlaylist = (file: File) => /\.(m3u8?|pls)$/i.test(file.name);
      const audio = files.filter((file) => !isPlaylist(file));
      const ids = queue.queue.add(audio);
      const lists = files.filter(isPlaylist);
      if (lists.length > 0) book.add(lists, ids, audio.map((file) => file.name));
    },
    addOne: (file, signal) => addAndWait(queue.queue, file, signal),
    retry: (id) => queue.queue.retry(id),
    retryAll: () => queue.queue.retryAllFailed(),
    cancel: () => queue.queue.cancel(),
    clear: () => {
      queue.queue.clearFinished();
      book.check();
      setReports([]);
    },
  };
}

async function send(path: string, body: unknown): Promise<{ status: number; body: unknown } | null> {
  try {
    const response = await sessionFetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), credentials: "same-origin" });
    return { status: response.status, body: await response.json().catch(() => null) };
  } catch {
    return null;
  }
}
