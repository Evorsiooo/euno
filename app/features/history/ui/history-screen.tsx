import { useEffect, useMemo, useState, type FormEvent } from "react";
import { withQuery, type Addressed } from "../../../shared/ui/address";
import { Button } from "../../../shared/ui/button";
import { FilterField } from "../../../shared/ui/filter-field";
import { Skeleton } from "../../../shared/ui/loading";
import { EmptyState, ErrorState } from "../../../shared/ui/states";
import { Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow } from "../../../shared/ui/table";
import { Switch } from "../../../shared/ui/toggle";
import { TopBar } from "../../../shared/ui/top-bar";
import { NO_FILTER, readFilter, rangeIsBackwards, type HistoryFilter, type Play } from "../model/history";
import { useHistory, type HistoryState } from "../model/useHistory";

const sourceOf = (play: Play): string => play.djName ?? "Auto-DJ";

function Rows({ rows }: { rows: readonly Play[] }) {
  return (
    <Table label="History" columns="fixed">
      <TableHead>
        <TableRow className="hover:bg-surface-muted">
          <TableHeaderCell className="w-28 desktop:w-48">Time</TableHeaderCell>
          <TableHeaderCell>Title</TableHeaderCell>
          <TableHeaderCell className="hidden desktop:table-cell">Artist</TableHeaderCell>
          <TableHeaderCell className="hidden w-40 desktop:table-cell">Source</TableHeaderCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {rows.map((play) => (
          <TableRow key={play.startedAtUtcMs}>
            <TableCell className="text-fg-muted">
              <time dateTime={new Date(play.startedAtUtcMs).toISOString()}>{new Date(play.startedAtUtcMs).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" })}</time>
            </TableCell>
            <TableCell className="font-semibold break-anywhere">
              {play.title}
              {play.isJingle ? <span className="font-normal text-fg-muted"> (jingle)</span> : null}
              {/* On a narrower window the artist and source move under the title, where their columns are hidden. */}
              <span className="block text-caption font-normal text-fg-muted desktop:hidden">{[play.artist, sourceOf(play)].filter((part) => part !== "").join(" · ")}</span>
            </TableCell>
            <TableCell className="hidden break-anywhere desktop:table-cell">{play.artist}</TableCell>
            <TableCell className="hidden break-anywhere desktop:table-cell">{sourceOf(play)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function Body({ state, filtered, reload, more, clear }: { state: HistoryState; filtered: boolean; reload: () => void; more: () => void; clear: () => void }) {
  if (state.status === "loading") {
    return (
      <div role="status" aria-label="Loading the history" className="flex flex-col gap-2 p-3">
        <Skeleton className="h-touch" />
        <Skeleton className="h-touch" />
        <Skeleton className="h-touch" />
      </div>
    );
  }
  if (state.status === "error") {
    return (
      <ErrorState className="m-3" title="Could not load history" action={<Button onClick={reload}>Try again</Button>}>
        Try again.
      </ErrorState>
    );
  }
  if (state.rows.length === 0) {
    return filtered ? (
      <EmptyState className="m-3" title="No plays in this range" action={<Button onClick={clear}>Clear filters</Button>}>
        Try other dates.
      </EmptyState>
    ) : (
      <EmptyState className="m-3" title="Nothing has played yet">
        Tracks appear here once the station has played them.
      </EmptyState>
    );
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

/** The Admin "History" screen (ux-spec 5.6): what was played. Reading only. */
export function HistoryScreen({ search, onNavigate }: Addressed) {
  const filter = useMemo(() => readFilter(search), [search]);
  const [draft, setDraft] = useState<HistoryFilter>(filter);
  // Back and links change the address: the boxes follow it.
  useEffect(() => setDraft(filter), [filter]);
  const { state, reload, more } = useHistory(filter);
  const backwards = rangeIsBackwards(draft);
  const show = (next: HistoryFilter) => {
    setDraft(next);
    onNavigate(withQuery("/admin/history", { from: next.fromDay, to: next.toDay, jingles: next.jingles ? "1" : null }), { keepScroll: true });
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!backwards) show(draft);
  };
  return (
    <>
      <TopBar
        title="History"
        loose
        tools={
          <form onSubmit={submit} className="flex min-w-0 flex-1 flex-wrap items-center gap-2" aria-label="Filter the history">
            <FilterField label="From" type="date" value={draft.fromDay} onChange={(e) => setDraft({ ...draft, fromDay: e.target.value })} />
            <FilterField label="To" type="date" value={draft.toDay} onChange={(e) => setDraft({ ...draft, toDay: e.target.value })} {...(backwards ? { error: "Pick a day on or after the start." } : {})} />
            <Button type="submit" variant="primary" disabled={backwards} focusableWhenDisabled>
              Show
            </Button>
            <Button type="button" onClick={() => show(NO_FILTER)}>
              Clear
            </Button>
            <Switch label="Show jingles" checked={draft.jingles} onCheckedChange={(jingles) => show({ ...draft, jingles })} />
          </form>
        }
      />
      <div className="flex min-w-0 flex-1 flex-col bg-surface">
        <Body state={state} filtered={filter.fromDay !== "" || filter.toDay !== ""} reload={reload} more={more} clear={() => show(NO_FILTER)} />
      </div>
    </>
  );
}
