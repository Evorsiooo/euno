import { useState } from "react";
import { sizeText } from "../../../entities/storage/size";
import { Button } from "../../../shared/ui/button";
import { ConfirmDialog } from "../../../shared/ui/dialog";
import { Skeleton } from "../../../shared/ui/loading";
import { Notice } from "../../../shared/ui/notice";
import { Section } from "../../../shared/ui/section";
import { SelectField } from "../../../shared/ui/select";
import { ErrorState } from "../../../shared/ui/states";
import { dateTimeText } from "../../../shared/ui/time";
import { TopBar } from "../../../shared/ui/top-bar";
import { running, useBackups, type BackupRow, type Backups, type BackupView, type Progress } from "../model/backups";
import { ScheduleForm } from "./schedule-form";
import { ConnectForm, Connected } from "./storage-form";
import { PRESETS } from "./words";

const PHASES: Readonly<Record<string, string>> = { database: "Saving the database", list: "Listing files", copy: "Copying files", finish: "Finishing", remove: "Removing old backups", sweep: "Removing old backups", check: "Checking the backup", clear: "Putting the database back", rows: "Putting the database back", files: "Checking the files" };

function Missing({ progress }: { progress: Progress }) {
  if (progress.stopped !== null) {
    return (
      <Notice tone="error" title="The station is incomplete.">
        {progress.stopped}
      </Notice>
    );
  }
  const missing = progress.missing ?? 0;
  const skipped = progress.skipped === 0 ? null : <Notice tone="warn">{progress.skipped === 1 ? "1 record" : `${progress.skipped} records`} made while that backup was being taken could not be brought back.</Notice>;
  if (missing === 0) {
    return (
      <>
        <Notice tone="synced">The backup is restored and every file was found.</Notice>
        {skipped}
      </>
    );
  }
  return (
    <>
      {skipped}
    <Notice tone="warn" title={`Restored. ${missing === 1 ? "1 file" : `${missing} files`} could not be found.`}>
      {progress.names.length === 0 ? (
        <p>None of them is a song.</p>
      ) : (
        <ul className="list-inside list-disc break-anywhere">
          {progress.names.map((name, index) => (
            <li key={index}>{name}</li>
          ))}
        </ul>
      )}
    </Notice>
    </>
  );
}

const RESTORING = new Set(["check", "clear", "rows", "files"]);

function UnderWay({ backups, progress, usable }: { backups: Backups; progress: Progress; usable: boolean }) {
  const restore = progress.kind === "restore";
  const doing = restore && !RESTORING.has(progress.phase) ? "Backing up what is there now first" : (PHASES[progress.phase] ?? "Working");
  return (
    <Section title={restore ? "Restoring" : "Backing up"} description="Leaving this page is fine. It carries on more slowly, as the station is used.">
      <p role="status">{doing}</p>
      {usable ? null : <Notice tone="error">The backup storage key cannot be read. Stop this, then connect the storage again.</Notice>}
      <ConfirmDialog
        trigger={<Button className="self-start">Stop</Button>}
        title={restore ? "Stop the restore?" : "Stop this backup?"}
        description={restore ? "A restore that is part way leaves the station incomplete until you restore again." : "Nothing is kept of this one."}
        confirmLabel="Stop"
        cancelLabel="Carry on"
        onConfirm={() => void backups.act("cancel", {})}
      />
    </Section>
  );
}

const WENT_WRONG = { invalid: "That did not work.", unreachable: "The backup storage did not answer.", busy: "Something is already under way.", failed: "That did not work. Try again in a moment." } as const;

function Report({ backups, progress }: { backups: Backups; progress: Progress }) {
  return (
    <>
      <Missing progress={progress} />
      {progress.stopped === null ? (
        <Button className="self-start" onClick={() => void backups.act("cancel", {})}>
          Dismiss
        </Button>
      ) : (
        <ConfirmDialog
          trigger={<Button variant="danger" className="self-start">Keep it as it is</Button>}
          title="Keep the station as it is?"
          description="Backups start again, of the station as it is now. Older good backups are removed as new ones are made."
          confirmLabel="Keep it as it is"
          cancelLabel="I will restore again"
          onConfirm={() => void backups.act("cancel", { accept: true })}
        />
      )}
    </>
  );
}

const cannotStart = (backups: Backups, view: BackupView): boolean => backups.busy || view.storage?.usable !== true || (view.progress !== null && view.progress.stopped !== null);

function Now({ backups, view }: { backups: Backups; view: BackupView }) {
  const [preset, setPreset] = useState<string>(view.preset);
  const progress = view.progress;
  if (progress !== null && running(progress)) return <UnderWay backups={backups} progress={progress} usable={view.storage?.usable === true} />;
  return (
    <Section title="Back up now" description={view.lastFinishedUtcMs === null ? "No backup has been made from here yet." : `Last finished ${dateTimeText(view.lastFinishedUtcMs)}.`}>
      {view.error === null ? null : <Notice tone="error">{view.error}</Notice>}
      {progress === null ? null : <Report backups={backups} progress={progress} />}
      {backups.result === null || backups.result === "ok" ? null : <Notice tone="error">{WENT_WRONG[backups.result]}</Notice>}
      <SelectField label="What to back up" name="backup-now" options={PRESETS} value={preset} onChange={(e) => setPreset(e.target.value)} />
      <Button variant="primary" className="self-start" disabled={cannotStart(backups, view)} focusableWhenDisabled onClick={() => void backups.act("start", { preset })}>
        Back up now
      </Button>
    </Section>
  );
}

function Row({ row, backups, locked }: { row: BackupRow; backups: Backups; locked: boolean }) {
  const when = dateTimeText(row.atUtcMs);
  return (
    <li className="flex min-w-0 flex-wrap items-center gap-3 border-t border-line py-2">
      <div className="min-w-0 flex-1 basis-48">
        <p className="font-semibold break-anywhere">{when}</p>
        <p className="text-caption text-fg-muted">
          {row.preset === "full" ? "With songs" : "Without song audio"}, {sizeText(row.bytes)} of files{row.beforeRestore ? ", made before a restore" : ""}
          {row.left === 0 ? "" : `. ${row.left === 1 ? "1 file" : `${row.left} files`} could not be copied`}
        </p>
      </div>
      <ConfirmDialog
        trigger={<Button disabled={locked} focusableWhenDisabled aria-label={`Restore the backup of ${when}`}>Restore</Button>}
        title={`Restore the backup of ${when}?`}
        description="Everything on the station goes back to how it was then. What is there now is backed up first. Your own sign-in stays. Do not use the station while it runs."
        confirmLabel="Restore"
        cancelLabel="Keep things as they are"
        onConfirm={() => void backups.act("restore", { id: row.id })}
      />
    </li>
  );
}

function List({ backups, view }: { backups: Backups; view: BackupView }) {
  return (
    <Section title="Backups">
      {view.backups === null ? <Notice tone="error">The backup storage could not be read.</Notice> : null}
      {view.backups?.length === 0 ? <p className="text-fg-muted">There are none yet.</p> : null}
      <ul className="flex min-w-0 flex-col">
        {view.backups?.map((row) => <Row key={row.id} row={row} backups={backups} locked={backups.busy || running(view.progress)} />)}
      </ul>
    </Section>
  );
}

function Body() {
  const backups = useBackups();
  const { state } = backups;
  if (state.status === "loading") {
    return (
      <div role="status" aria-label="Loading backups" className="flex max-w-180 flex-col gap-2">
        <Skeleton className="h-touch" />
        <Skeleton className="h-touch" />
      </div>
    );
  }
  if (state.status === "error") {
    return (
      <ErrorState title="Could not load backups" action={<Button onClick={backups.reload}>Try again</Button>}>
        Check your connection and try again.
      </ErrorState>
    );
  }
  if (state.storage === null) {
    return (
      <div className="flex max-w-180 min-w-0 flex-col">
        <ConnectForm backups={backups} />
      </div>
    );
  }
  return (
    <div className="flex max-w-180 min-w-0 flex-col">
      <Now backups={backups} view={state} />
      <List backups={backups} view={state} />
      <ScheduleForm />
      <Connected backups={backups} storage={state.storage} />
    </div>
  );
}

/** Backups (ux-spec 6): where they go, when they are made, and putting one back. */
export function BackupsScreen({ onBack }: { onBack: () => void }) {
  return (
    <>
      <TopBar
        title="Backups"
        beside={
          <Button variant="quiet" onClick={onBack}>
            Back to Storage
          </Button>
        }
      />
      <div className="min-w-0 p-3 tablet:p-6">
        <Body />
      </div>
    </>
  );
}
