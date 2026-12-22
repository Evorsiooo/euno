import { useRef, type DragEvent, type ReactNode } from "react";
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

/** Lets files be dropped anywhere on the screen. A drop that holds no files does nothing. */
export function DropArea({ onChoose, children }: { onChoose: (files: readonly File[]) => void; children: ReactNode }) {
  const hasFiles = (event: DragEvent) => event.dataTransfer.types.includes("Files");
  return (
    <div
      className="flex min-w-0 flex-1 flex-col"
      onDragOver={(event) => {
        if (hasFiles(event)) event.preventDefault();
      }}
      onDrop={(event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        onChoose([...event.dataTransfer.files]);
      }}
    >
      {children}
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

/**
 * The Add tracks progress panel (ux-spec 5.2): one row per file with its step, the reason when it failed and Retry, a bar while the
 * bytes are on their way, and the actions for the whole list. Shows nothing until a file was added.
 */
export function UploadPanel({
  rows,
  reports = [],
  onRetry,
  onRetryAll,
  onCancel,
  onClear,
}: {
  rows: readonly FileRow[];
  /** Short reports of imported playlist files, one list of lines each. */
  reports?: readonly (readonly string[])[];
  onRetry: (id: string) => void;
  onRetryAll: () => void;
  onCancel: () => void;
  onClear: () => void;
}) {
  if (rows.length === 0 && reports.length === 0) return null;
  const busy = rows.some((row) => row.status !== "done" && row.status !== "failed");
  const failed = rows.some((row) => row.status === "failed");
  const finished = reports.length > 0 || rows.some((row) => row.status === "done" || row.status === "failed");
  return (
    <Surface aria-label="Adding tracks" role="region" className="flex flex-col gap-2">
      <div className="flex min-w-0 flex-wrap items-center gap-3">
        <h2 className="text-body font-semibold text-fg">Adding tracks</h2>
        <p role="status" className="min-w-0 flex-1 text-caption text-fg-muted">
          {rows.length === 0 ? "Playlist file" : summary(rows)}
        </p>
        {busy ? (
          <Button variant="secondary" onClick={onCancel}>
            Cancel all
          </Button>
        ) : null}
        {failed && !busy ? (
          <Button variant="secondary" onClick={onRetryAll}>
            Retry failed
          </Button>
        ) : null}
        {finished && !busy ? (
          <Button variant="quiet" onClick={onClear}>
            Clear list
          </Button>
        ) : null}
      </div>
      <div role="status" className="flex min-w-0 flex-col gap-2">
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
      <ul className="flex min-w-0 flex-col divide-y divide-line">
        {rows.map((row) => (
          <Row key={row.id} row={row} onRetry={onRetry} />
        ))}
      </ul>
    </Surface>
  );
}
