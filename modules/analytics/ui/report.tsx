/** The Listeners page block: how many listen, for how long and from which parts of the world (ux-spec 9.3). */
import { useCallback, useEffect, useState } from "react";
import { send } from "../../../app/entities/http/send";
import { Button } from "../../../app/shared/ui/button";
import { Skeleton } from "../../../app/shared/ui/loading";
import { ErrorState } from "../../../app/shared/ui/states";
import { Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow } from "../../../app/shared/ui/table";
import { Tabs } from "../../../app/shared/ui/tabs";
import { analyticsManifest } from "../manifest";
import { figuresOf, hoursText, nowOf, placeText, type Figures } from "./parse";

const PERIODS = [
  { id: "1", label: "24 hours" },
  { id: "7", label: "7 days" },
  { id: "30", label: "30 days" },
];
type Load = "loading" | "error" | Figures;

/** The totals of a period: read once, as they look at every count in it. */
function useFigures(days: string): { load: Load; retry: () => void } {
  const [load, setLoad] = useState<Load>("loading");
  const [round, setRound] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoad("loading");
    send("GET", `${analyticsManifest.apiPrefix}/report?days=${days}`, undefined, controller.signal).then(
      (reply) => setLoad((reply?.status === 200 ? figuresOf(reply.body) : null) ?? "error"),
      () => undefined,
    );
    return () => controller.abort();
  }, [days, round]);
  const retry = useCallback(() => setRound((n) => n + 1), []);
  return { load, retry };
}

/** "Listening now" moves, so it alone is read again while the page is in front. Null until the first answer. */
function useListeningNow(): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let every = 0;
    const ask = () => {
      send("GET", `${analyticsManifest.apiPrefix}/now`, undefined, controller.signal).then(
        (reply) => {
          const read = reply?.status === 200 ? nowOf(reply.body) : null;
          // A later read that fails keeps the figure already on screen.
          if (read !== null) {
            setNow(read.now);
            every = read.refreshSeconds * 1_000;
          }
          if (every > 0) timer = setTimeout(again, every);
        },
        () => undefined,
      );
    };
    const again = () => {
      if (document.visibilityState === "hidden") timer = setTimeout(again, every);
      else ask();
    };
    ask();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, []);
  return now;
}

function Figure({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="flex min-w-0 flex-col rounded-control border border-line bg-surface p-3">
      <dt className="text-caption break-anywhere text-fg-muted">{label}</dt>
      <dd className="text-heading font-semibold break-anywhere tabular-nums">{value}</dd>
      {note === undefined ? null : <dd className="text-caption break-anywhere text-fg-muted">{note}</dd>}
    </div>
  );
}

const when = (ms: number) => new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(ms);

function Result({ figures, now }: { figures: Figures; now: number | null }) {
  return (
    <>
      <dl className="grid min-w-0 grid-cols-1 gap-3 tablet:grid-cols-3">
        <Figure label="Listening now" value={now === null ? "–" : now.toLocaleString()} />
        <Figure label="Most at once" value={figures.peak.toLocaleString()} {...(figures.peakAtUtcMs === null ? {} : { note: when(figures.peakAtUtcMs) })} />
        <Figure label="Hours listened" value={hoursText(figures.hours)} />
      </dl>
      {figures.regions.length === 0 ? (
        <p className="text-fg-muted">No listening recorded yet.</p>
      ) : (
        <Table label="Where listeners are" columns="fixed">
          <TableHead>
            <TableRow>
              <TableHeaderCell>Part of the world</TableHeaderCell>
              <TableHeaderCell numeric className="w-32 !whitespace-normal">Hours listened</TableHeaderCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {figures.regions.map((region) => (
              <TableRow key={`${region.area}${region.offsetHours}`}>
                <TableCell>{placeText(region)}</TableCell>
                <TableCell numeric>{hoursText(region.hours)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <p className="text-caption text-fg-muted">Replays are not counted.</p>
    </>
  );
}

export function ListeningReport() {
  const [days, setDays] = useState("7");
  const { load, retry } = useFigures(days);
  const now = useListeningNow();
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex min-w-0">
        <Tabs variant="segmented" label="Period" value={days} onValueChange={setDays} items={PERIODS} />
      </div>
      {load === "loading" ? (
        <Skeleton className="h-touch w-full" />
      ) : load === "error" ? (
        <ErrorState title="Could not load this" action={<Button onClick={retry}>Try again</Button>}>
          Check your connection and try again.
        </ErrorState>
      ) : (
        <Result figures={load} now={now} />
      )}
    </div>
  );
}
