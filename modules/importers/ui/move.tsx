import { useEffect, useRef, useState, type FormEvent } from "react";
import type { ModuleSlotProps } from "../../clientTypes";
import { useStation } from "../../../app/entities/station/station";
import { Button } from "../../../app/shared/ui/button";
import { ConfirmDialog } from "../../../app/shared/ui/dialog";
import { TextField } from "../../../app/shared/ui/field";
import { Notice } from "../../../app/shared/ui/notice";
import { ProgressBar } from "../../../app/shared/ui/progress";
import { Checkbox } from "../../../app/shared/ui/toggle";
import { useLeaveGuard } from "../../../app/shared/ui/use-leave-guard";
import { useMove, type Form, type Run } from "../model/useMove";

type AskProps = { form: Form; change: (part: Partial<Form>) => void; onStart: (form: Form) => void };

function Ask({ form, change, onStart }: AskProps) {
  const ready = form.address.trim() !== "" && form.key.trim() !== "" && form.station.trim() !== "";
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (ready) onStart(form);
  };
  return (
    <form onSubmit={submit} aria-label="Move from AzuraCast" className="flex max-w-90 min-w-0 flex-col gap-3">
      <TextField label="AzuraCast address" type="url" inputMode="url" placeholder="https://radio.example.com" value={form.address} onValueChange={(address) => change({ address })} />
      <TextField label="API key" type="password" autoComplete="off" hint="Made in AzuraCast under My API Keys. It is sent only to AzuraCast and is not kept." value={form.key} onValueChange={(key) => change({ key })} />
      <TextField label="Station" hint="Its short name, as in the address of its public page." value={form.station} onValueChange={(station) => change({ station })} />
      <Checkbox label="Also use its time zone" checked={form.useTimeZone} onCheckedChange={(useTimeZone) => change({ useTimeZone })} />
      <Button type="submit" className="self-start" disabled={!ready}>
        Start moving
      </Button>
    </form>
  );
}

function Working({ run, onStop }: { run: Extract<Run, { status: "working" }>; onStop: () => void }) {
  return (
    <div className="flex max-w-90 min-w-0 flex-col gap-3">
      <ProgressBar label={run.total === 0 ? run.step : `${run.step}: ${run.done} of ${run.total}`} value={run.total === 0 ? null : (run.done / run.total) * 100} />
      <p className="text-fg-muted">Keep this page open. If it stops, start again: what has arrived is not sent twice.</p>
      <Button variant="secondary" className="self-start" onClick={onStop}>
        Stop
      </Button>
    </div>
  );
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function Result({ run }: { run: Extract<Run, { status: "done" }> }) {
  const { report } = run;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Notice tone={report.failed === 0 ? "synced" : "warn"}>
        {count(report.added, "song", "songs")} added{report.already > 0 ? `, ${report.already} already here` : ""}
        {report.failed > 0 ? `, ${report.failed} not added` : ""}. {count(report.playlists, "playlist", "playlists")}, {count(report.accounts, "DJ account", "DJ accounts")} and {count(report.shows, "show time", "show times")} added.
      </Notice>
      <h4 className="font-semibold">Check these</h4>
      <ul className="flex min-w-0 list-disc flex-col gap-1 pl-5 text-fg-muted">
        {report.notes.map((note, index) => (
          <li key={index} className="break-anywhere">
            {note}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Moving a station over from AzuraCast, run by this page: it must stay open until it is done. */
export function MoveFromAzuraCast({ addTrack }: ModuleSlotProps) {
  const { run, start, stop } = useMove(addTrack);
  const [leave, setLeave] = useState<(() => void) | null>(null);
  // Held here, so that a failed or finished run does not empty the form.
  const [form, setForm] = useState<Form>({ address: "", key: "", station: "", useTimeZone: true });
  const change = (part: Partial<Form>) => setForm((now) => ({ ...now, ...part }));
  const working = run.status === "working";
  useLeaveGuard(false, (carryOn) => setLeave(() => carryOn), () => false, working);
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (run.status === "done") top.current?.focus();
  }, [run.status]);
  // The switch as saved. Moving uses the Library's own routes, so it would run with the module off.
  const off = !useStation().modules.includes("importers");
  if (addTrack === undefined) return null;
  if (off && run.status === "idle") return <p className="text-fg-muted">Turn Import on and save first.</p>;
  return (
    <div ref={top} tabIndex={-1} className="flex min-w-0 flex-col gap-3">
      <p className="text-fg-muted">Copies songs, playlists, DJs and their times from an AzuraCast station. Nothing there is changed.</p>
      {run.status === "problem" ? <Notice tone="error">{run.message}</Notice> : null}
      {run.status === "working" ? <Working run={run} onStop={stop} /> : <Ask form={form} change={change} onStart={start} />}
      {run.status === "done" ? <Result run={run} /> : null}
      <ConfirmDialog
        open={leave !== null}
        onOpenChange={(open) => (open ? undefined : setLeave(null))}
        title="Stop moving?"
        description="Leaving this page stops the move. What has arrived stays, and starting again carries on."
        confirmLabel="Leave and stop"
        cancelLabel="Keep moving"
        onConfirm={() => leave?.()}
      />
    </div>
  );
}
