import { useEffect, useRef, useState, type ReactNode } from "react";
import { droppedFiles } from "../model/droppedFiles";
import { overallProgress, timeLeft } from "../model/progress";
import { Button } from "../../../shared/ui/button";
import { Icon } from "../../../shared/ui/icons";
import { ProgressBar } from "../../../shared/ui/progress";
import { Surface } from "../../../shared/ui/surface";
import { STATUS_LABEL } from "../model/messages";
import type { FileRow } from "../model/types";

const ACCEPT = "audio/mpeg,audio/mp4,.mp3,.m4a,.wav,.flac,.ogg,.opus,.webm,.m3u,.m3u8,.pls";

/** The main button of the Library: opens the file picker. The chosen files go to `onChoose`. */
export function AddTracksButton({ onChoose }: { onChoose: (files: readonly File[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button variant="primary" onClick={() => input.current?.click()}>
        <Icon name="plus" className="size-4" />
        Add tracks
      </Button>
      <input
        ref={input}
        type="file"
        multiple
        accept={ACCEPT}
        tabIndex={-1}
        aria-hidden="true"
        data-testid="add-tracks-input"
        className="hidden"
        onChange={(event) => {
          onChoose([...(event.target.files ?? [])]);
          event.target.value = "";
        }}
      />
    </>
  );
}

/**
 * Lets files and folders be dropped anywhere in the window while this screen is open, and says so while files are held
 * over it. A drop that holds no files does nothing, and neither does dragging something that is already on the page
 * (a picture, say).
 */
function useFileDrop(onChoose: (files: readonly File[]) => void): boolean {
  const [over, setOver] = useState(false);
  const choose = useRef(onChoose);
  choose.current = onChoose;
  useEffect(() => {
    let fromPage = false;
    const hasFiles = (event: DragEvent) => !fromPage && event.dataTransfer?.types.includes("Files") === true;
    const handlers = {
      dragstart: () => {
        fromPage = true;
      },
      dragend: () => {
        fromPage = false;
      },
      dragover: (event: DragEvent) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        setOver(true);
      },
      dragleave: (event: DragEvent) => {
        // Nothing entered: the pointer left the window. Moving between things on the page names the one entered.
        if (event.relatedTarget === null) setOver(false);
      },
      drop: (event: DragEvent) => {
        setOver(false);
        if (!hasFiles(event) || event.dataTransfer === null) return;
        event.preventDefault();
        void droppedFiles(event.dataTransfer).then((files) => (files.length > 0 ? choose.current(files) : undefined));
      },
    } as const;
    const all = Object.entries(handlers) as [keyof typeof handlers, (event: DragEvent) => void][];
    for (const [type, run] of all) window.addEventListener(type, run);
    return () => {
      for (const [type, run] of all) window.removeEventListener(type, run);
    };
  }, []);
  return over;
}

export function DropArea({ onChoose, children }: { onChoose: (files: readonly File[]) => void; children: ReactNode }) {
  const over = useFileDrop(onChoose);
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      {children}
      {over ? (
        // Only a picture of what will happen: the Add tracks button does the same for a keyboard or a screen reader.
        <div aria-hidden="true" data-testid="drop-overlay" className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-canvas/80 p-4">
          <p className="flex items-center gap-2 rounded-surface border-2 border-dashed border-ink bg-surface px-6 py-5 text-title font-semibold text-fg">
            <Icon name="plus" className="size-5" />
            Drop to add tracks
          </p>
        </div>
      ) : null}
    </div>
  );
}

function summary(rows: readonly FileRow[]): string {
  const done = rows.filter((row) => row.status === "done").length;
  const failed = rows.filter((row) => row.status === "failed").length;
  const base = `${done} of ${rows.length} done`;
  return failed === 0 ? base : `${base}, ${failed} failed`;
}

function Row({ row, onRetry }: { row: FileRow; onRetry: (id: string) => void }) {
  return (
    <li className="flex min-w-0 flex-col gap-1 py-2">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
        <span className="min-w-0 flex-1 break-anywhere text-body text-fg">{row.name}</span>
        <span className="text-caption font-semibold text-fg-muted">{STATUS_LABEL[row.status]}</span>
        {row.status === "failed" ? (
          <Button variant="secondary" onClick={() => onRetry(row.id)} aria-label={`Retry ${row.name}`}>
            Retry
          </Button>
        ) : null}
      </div>
      {row.message === null ? null : <p className="text-caption text-fg-muted">{row.message}</p>}
      {row.status === "uploading" && row.percent !== null ? <ProgressBar label={`Uploading ${row.name}`} value={row.percent} /> : null}
    </li>
  );
}

/** The bar for the whole list and, once the work has run a while, about how long it still needs. */
function Overall({ rows }: { rows: readonly FileRow[] }) {
  const value = overallProgress(rows);
  const latest = useRef(value);
  latest.current = value;
  const [left, setLeft] = useState<string | null>(null);
  useEffect(() => {
    const started = Date.now();
    const from = latest.current;
    const timer = setInterval(() => setLeft(timeLeft(Date.now() - started, from, latest.current)), 1_000);
    return () => clearInterval(timer);
  }, []);
  return (
    <>
      <ProgressBar label="All files" value={Math.round(value * 100)} />
      {left === null ? null : <p className="text-caption text-fg-muted">{left}</p>}
    </>
  );
}

/** Says each new failure once to screen readers; the count alone does not say which file or why. */
function FailureNews({ rows }: { rows: readonly FileRow[] }) {
  const said = useRef(new Set<string>());
  const [news, setNews] = useState("");
  useEffect(() => {
    const failed = rows.filter((row) => row.status === "failed");
    const fresh = failed.filter((row) => !said.current.has(row.id));
    said.current = new Set(failed.map((row) => row.id));
    if (fresh.length === 0) return;
    const [first] = fresh;
    setNews(fresh.length === 1 ? `${first?.name}: ${first?.message ?? "Failed"}` : `${fresh.length} files failed.`);
  }, [rows]);
  return (
    <p role="status" className="sr-only">
      {news}
    </p>
  );
}

/** The short report of each playlist file that was brought in. */
function Reports({ reports, importing }: { reports: readonly (readonly string[])[]; importing: boolean }) {
  return (
    <div role="status" className="flex min-w-0 flex-col gap-2">
      {importing ? <p className="text-caption text-fg-muted">Making the playlist</p> : null}
      {reports.map((lines, index) => (
        <div key={index} className="flex min-w-0 flex-col gap-1 text-caption text-fg">
          {lines.map((line) => (
            <p key={line} className="break-anywhere">
              {line}
            </p>
          ))}
        </div>
      ))}
    </div>
  );
}

/** What can be done with the whole list, as it stands. */
function actionsFor(rows: readonly FileRow[], reports: number, importing: boolean) {
  const busy = rows.some((row) => row.status !== "done" && row.status !== "failed");
  const ended = reports > 0 || rows.some((row) => row.status === "done" || row.status === "failed");
  // Clearing waits for the playlist, so its report is not lost.
  return { busy, retry: !busy && rows.some((row) => row.status === "failed"), clear: !busy && !importing && ended };
}

/**
 * The Add tracks progress panel (ux-spec 5.2): one row per file with its step, the reason when it failed and Retry, a bar while the
 * bytes are on their way, and the actions for the whole list. Shows nothing until a file was added.
 */
export function UploadPanel({
  rows,
  reports = [],
  importing = false,
  onRetry,
  onRetryAll,
  onCancel,
  onClear,
}: {
  rows: readonly FileRow[];
  /** Short reports of imported playlist files, one list of lines each. */
  reports?: readonly (readonly string[])[];
  /** A playlist file is being brought in: its report is still to come. */
  importing?: boolean;
  onRetry: (id: string) => void;
  onRetryAll: () => void;
  onCancel: () => void;
  onClear: () => void;
}) {
  if (rows.length === 0 && reports.length === 0 && !importing) return null;
  const can = actionsFor(rows, reports.length, importing);
  return (
    <Surface aria-label="Adding tracks" role="region" className="flex flex-col gap-2">
      <div className="flex min-w-0 flex-wrap items-center gap-3">
        <h2 className="text-body font-semibold text-fg">Adding tracks</h2>
        <p role="status" className="min-w-0 flex-1 text-caption text-fg-muted">
          {rows.length === 0 ? "Playlist file" : summary(rows)}
        </p>
        {can.busy ? (
          <Button variant="secondary" onClick={onCancel}>
            Cancel all
          </Button>
        ) : null}
        {can.retry ? (
          <Button variant="secondary" onClick={onRetryAll}>
            Retry failed
          </Button>
        ) : null}
        {can.clear ? (
          <Button variant="quiet" onClick={onClear}>
            Clear list
          </Button>
        ) : null}
      </div>
      {can.busy && rows.length > 1 ? <Overall rows={rows} /> : null}
      <FailureNews rows={rows} />
      <Reports reports={reports} importing={importing} />
      <ul className="flex min-w-0 flex-col divide-y divide-line">
        {rows.map((row) => (
          <Row key={row.id} row={row} onRetry={onRetry} />
        ))}
      </ul>
    </Surface>
  );
}
