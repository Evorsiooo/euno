import { dateTimeText } from "../../../app/shared/ui/time";
import { useState } from "react";
import { Button } from "../../../app/shared/ui/button";
import { Skeleton } from "../../../app/shared/ui/loading";
import { Cover } from "../../../app/shared/ui/media";
import { Notice } from "../../../app/shared/ui/notice";
import { StatusBadge } from "../../../app/shared/ui/status-badge";
import { EmptyState, ErrorState } from "../../../app/shared/ui/states";
import { Tabs } from "../../../app/shared/ui/tabs";
import { REASON_LABELS, type ReportRow } from "../model/api";
import { useReports } from "../model/use-reports";

const TABS = [
  { id: "new", label: "New" },
  { id: "done", label: "Done" },
];

const reasonOf = (row: ReportRow): string => (REASON_LABELS as Readonly<Record<string, string>>)[row.reason] ?? "A problem";

type Change = ReturnType<typeof useReports>["change"];

function Row({ row, busy, change }: { row: ReportRow; busy: boolean; change: Change }) {
  return (
    <li className="flex min-w-0 flex-col gap-2 border-b border-line py-3 wide:flex-row wide:items-center wide:gap-4">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        {row.subject === "" ? null : <Cover url={null} />}
        <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="font-semibold">{reasonOf(row)}</span>
          {row.muted ? <StatusBadge signal="warn">Sender muted</StatusBadge> : null}
        </p>
        {row.note === "" ? null : <p className="break-anywhere">{row.note}</p>}
        <p className="text-caption break-anywhere text-fg-muted">
          {row.subject === "" ? null : `${row.subject} · `}
          <time dateTime={new Date(row.atUtcMs).toISOString()}>{dateTimeText(row.atUtcMs)}</time>
        </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy} focusableWhenDisabled onClick={() => change("done", { id: row.id, done: !row.done })}>
          {row.done ? "Mark as new" : "Mark done"}
        </Button>
        <Button variant="quiet" disabled={busy} focusableWhenDisabled onClick={() => change("mute", { id: row.id, muted: !row.muted })}>
          {row.muted ? "Unmute sender" : "Mute sender"}
        </Button>
      </div>
    </li>
  );
}

function Rows({ done }: { done: boolean }) {
  const { state, failed, busy, reload, more, change } = useReports(done);
  if (state.status === "loading") {
    return (
      <div role="status" aria-label="Loading reports" className="flex flex-col gap-2">
        <Skeleton className="h-touch" />
        <Skeleton className="h-touch" />
      </div>
    );
  }
  if (state.status === "error") {
    return (
      <ErrorState title="Could not load the reports" action={<Button onClick={reload}>Try again</Button>}>
        Check your connection and try again.
      </ErrorState>
    );
  }
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {failed ? <Notice tone="error">That did not work. Try again.</Notice> : null}
      {state.rows.length === 0 ? (
        <EmptyState title="No reports">{done ? "Reports you mark as done are listed here." : "What listeners report is listed here."}</EmptyState>
      ) : (
        <ul className="flex min-w-0 flex-col">
          {state.rows.map((row) => (
            <Row key={row.id} row={row} busy={busy} change={change} />
          ))}
        </ul>
      )}
      {state.next === null ? null : (
        <Button className="self-start" disabled={busy} focusableWhenDisabled onClick={more}>
          Show more
        </Button>
      )}
    </div>
  );
}

/** The Listeners page's reports block (ux-spec 9.3): newest first, New or Done, Mute sender. */
export function ReportList() {
  const [tab, setTab] = useState("new");
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="self-start">
        <Tabs variant="segmented" label="Which reports" items={TABS} value={tab} onValueChange={setTab} />
      </div>
      <Rows key={tab} done={tab === "done"} />
    </div>
  );
}
