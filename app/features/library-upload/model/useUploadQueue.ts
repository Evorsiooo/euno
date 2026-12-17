import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { field } from "../../../entities/session/json";
import { makePrepare } from "./browserPrepare";
import { createBrowserPreparePool, type PrepareSettings } from "./prepare";
import { UploadQueue } from "./queue";
import type { FileRow, UploadLimits } from "./types";
import { putBytes, uploadApi } from "./uploadApi";
import { DEFAULT_PREPARE_ANALYSIS_OPTIONS } from "../../../../core";

/** The admin numbers this flow reads. Until they arrive (or if they cannot be read) these cautious values are used. */
/** Equal to the seeds of the admin groups `prepare` and `library` (a test keeps them equal), so a page that cannot read the settings behaves like a fresh install. */
export const UPLOAD_FALLBACK: { prepare: PrepareSettings; batch: number; maxTagLength: number; requestSeconds: number; stallSeconds: number } = {
  prepare: { ...DEFAULT_PREPARE_ANALYSIS_OPTIONS, parallelJobs: 2, jobTimeoutSeconds: 120, maxTrackSeconds: 900, decodeSampleRate: 44_100 },
  batch: 50,
  maxTagLength: 200,
  requestSeconds: 60,
  stallSeconds: 60,
};

const num = (value: unknown): number | undefined => (typeof value === "number" && Number.isFinite(value) ? value : undefined);

async function readGroup(key: string): Promise<unknown> {
  try {
    const response = await fetch(`/api/admin/settings/${key}`, { credentials: "same-origin" });
    return response.ok ? field(await response.json().catch(() => null), "settings") : undefined;
  } catch {
    return undefined;
  }
}

/** Reads the `prepare` and `library` settings once, before the first file is added; every round then asks for the latest read. */
async function readSettings(): Promise<typeof UPLOAD_FALLBACK> {
  const [prepare, library] = await Promise.all([readGroup("prepare"), readGroup("library")]);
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
  };
}

/**
 * The upload queue for the Add tracks panel: one queue per screen, stopped when the screen is left. `onAdded` runs after tracks
 * were added (the Library refreshes its table). Returns the rows and the actions the panel needs.
 */
export function useUploadQueue(onAdded: () => void): {
  readonly rows: readonly FileRow[];
  readonly add: (files: readonly File[]) => void;
  readonly retry: (id: string) => void;
  readonly retryAll: () => void;
  readonly cancel: () => void;
  readonly clear: () => void;
} {
  const settings = useRef(UPLOAD_FALLBACK);
  const onAddedRef = useRef(onAdded);
  onAddedRef.current = onAdded;
  const queue = useMemo(() => {
    const pool = createBrowserPreparePool(() => settings.current.prepare);
    const created = new UploadQueue({
      prepare: makePrepare(pool, () => settings.current.maxTagLength),
      api: uploadApi,
      put: putBytes,
      limits: (): UploadLimits => ({ batch: settings.current.batch, parallel: settings.current.prepare.parallelJobs, requestSeconds: settings.current.requestSeconds, stallSeconds: settings.current.stallSeconds }),
      newId: () => crypto.randomUUID(),
      onAdded: () => onAddedRef.current(),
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

  const rows = useSyncExternalStore(queue.queue.subscribe, queue.queue.getSnapshot);
  return {
    rows,
    add: (files) => queue.queue.add(files),
    retry: (id) => queue.queue.retry(id),
    retryAll: () => queue.queue.retryAllFailed(),
    cancel: () => queue.queue.cancel(),
    clear: () => queue.queue.clearFinished(),
  };
}
