import { dateTimeText } from "../../../shared/ui/time";
import { useMemo, useState, type FormEvent } from "react";
import { withQuery, type Addressed } from "../../../shared/ui/address";
import { Button } from "../../../shared/ui/button";
import { FilterField } from "../../../shared/ui/filter-field";
import { Skeleton } from "../../../shared/ui/loading";
import { EmptyState, ErrorState } from "../../../shared/ui/states";
import { StatusBadge } from "../../../shared/ui/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow } from "../../../shared/ui/table";
import { TopBar } from "../../../shared/ui/top-bar";
import { NO_FILTER, readFilter, rangeIsBackwards, sentenceOf, type AuditFilter, type AuditRow } from "../model/auditApi";
import { useAudit, type AuditState } from "../model/useAudit";

function Rows({ rows }: { rows: readonly AuditRow[] }) {
  return (
    <Table label="Audit log" columns="fixed">
      <TableHead>
        <TableRow className="hover:bg-surface-muted">
          <TableHeaderCell className="hidden w-48 desktop:table-cell">Time</TableHeaderCell>
          <TableHeaderCell className="w-28 desktop:w-48">Who</TableHeaderCell>
          <TableHeaderCell>What</TableHeaderCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {rows.map((row, index) => {
          const when = <time dateTime={new Date(row.atUtcMs).toISOString()}>{dateTimeText(row.atUtcMs)}</time>;
          return (
            <TableRow key={`${row.atUtcMs}-${index}`}>
              <TableCell className="hidden text-fg-muted desktop:table-cell">{when}</TableCell>
              <TableCell className="font-semibold">
                <span className="flex flex-wrap items-center gap-2">
                  {row.actor}
                  {row.byAi ? <StatusBadge signal="synced">by AI</StatusBadge> : null}
                </span>
              </TableCell>
              <TableCell>
                {sentenceOf(row)}
                {/* On a narrower window the time moves under the sentence, where its column is hidden. */}
                <span className="block text-caption text-fg-muted desktop:hidden">{when}</span>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

function Body({ state, filtered, reload, more }: { state: AuditState; filtered: boolean; reload: () => void; more: () => void }) {
  if (state.status === "loading") {
    return (
      <div role="status" aria-label="Loading the audit log" className="flex flex-col gap-2 p-3">
        <Skeleton className="h-touch" />
        <Skeleton className="h-touch" />
        <Skeleton className="h-touch" />
      </div>
    );
  }
  if (state.status === "error") {
    return (
      <ErrorState className="m-3" title="Could not load the audit log" action={<Button onClick={reload}>Try again</Button>}>
        Check your connection and try again.
      </ErrorState>
    );
  }
  if (state.rows.length === 0) {
    return <EmptyState className="m-3" title="Nothing to show">{filtered ? "No changes match these filters." : "Changes to accounts and settings will appear here."}</EmptyState>;
  }
  return (
    <div className="flex min-w-0 flex-col">
      <Rows rows={state.rows} />
      {state.moreFailed ? <ErrorState title="Could not load more">Try again in a moment.</ErrorState> : null}
      {state.next === null ? null : (
        <Button variant="secondary" onClick={more} disabled={state.loadingMore} focusableWhenDisabled className="m-3 self-start">
          {state.loadingMore ? "Loading" : "Show more"}
        </Button>
      )}
    </div>
  );
}

function Filters({ applied, onApply }: { applied: AuditFilter; onApply: (filter: AuditFilter) => void }) {
  const [draft, setDraft] = useState<AuditFilter>(applied);
  const backwards = rangeIsBackwards(draft);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!backwards) onApply(draft);
  };
  const reset = () => {
    setDraft(NO_FILTER);
    onApply(NO_FILTER);
  };
  return (
    <form onSubmit={submit} className="flex min-w-0 flex-1 flex-wrap items-center gap-2" aria-label="Filter the audit log">
      <FilterField label="From" type="date" value={draft.fromDay} onChange={(e) => setDraft({ ...draft, fromDay: e.target.value })} />
      <FilterField
        label="To"
        type="date"
        value={draft.toDay}
        onChange={(e) => setDraft({ ...draft, toDay: e.target.value })}
        {...(backwards ? { error: "Pick a day on or after the start." } : {})}
      />
      <FilterField label="Person" aria-label="Person's username" value={draft.person} onChange={(e) => setDraft({ ...draft, person: e.target.value })} />
      <Button type="submit" variant="primary" disabled={backwards} focusableWhenDisabled>
        Show
      </Button>
      <Button type="button" variant="secondary" onClick={reset}>
        Clear
      </Button>
    </form>
  );
}

/** The Admin "Audit log" screen (ux-spec 6.10): who changed what, and when. Reading only; there is nothing to edit. */
export function AuditScreen({ search, onNavigate }: Addressed) {
  const filter = useMemo(() => readFilter(search), [search]);
  const setFilter = (next: AuditFilter) => onNavigate(withQuery("/admin/settings/audit-log", { from: next.fromDay, to: next.toDay, person: next.person }), { keepScroll: true });
  const { state, reload, more } = useAudit(filter);
  const filtered = filter.fromDay !== "" || filter.toDay !== "" || filter.person.trim() !== "";
  return (
    <>
      <TopBar title="Audit log" loose tools={<Filters key={search} applied={filter} onApply={setFilter} />} />
      <div className="flex min-w-0 flex-1 flex-col bg-surface">
        <Body state={state} filtered={filtered} reload={reload} more={more} />
      </div>
    </>
  );
}
