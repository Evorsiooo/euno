/** The Listeners page block: how many listen, for how long and from which parts of the world (ux-spec 9.3). */
import { useCallback, useEffect, useState } from "react";
import { send } from "../../../app/entities/http/send";
import { Button } from "../../../app/shared/ui/button";
import { Skeleton } from "../../../app/shared/ui/loading";
import { ErrorState } from "../../../app/shared/ui/states";
import { Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow } from "../../../app/shared/ui/table";
import { Tabs } from "../../../app/shared/ui/tabs";
import { analyticsManifest } from "../manifest";
import { figuresOf, hoursText, placeText, type Figures } from "./parse";

const PERIODS = [
  { id: "1", label: "24 hours" },
  { id: "7", label: "7 days" },
  { id: "30", label: "30 days" },
];
/** "Listening now" moves, so the figures are read again while the page is in front. */
const AGAIN_MS = 60_000;

type Load = "loading" | "error" | Figures;

function useFigures(days: string): { load: Load; retry: () => void } {
  const [load, setLoad] = useState<Load>("loading");
  const [round, setRound] = useState(0);
  useEffect(() => setLoad("loading"), [days]);
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = () => {
      send("GET", `${analyticsManifest.apiPrefix}/report?days=${days}`, undefined, controller.signal).then(
        (reply) => {
          const figures = reply?.status === 200 ? figuresOf(reply.body) : null;
          // A later read that fails keeps the figures already on screen.
          setLoad((old) => figures ?? (typeof old === "object" ? old : "error"));
          timer = setTimeout(again, AGAIN_MS);
        },
        () => undefined,
      );
    };
    const again = () => {
      if (document.visibilityState === "hidden") timer = setTimeout(again, AGAIN_MS);
      else ask();
    };
    ask();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [days, round]);
  const retry = useCallback(() => {
    setLoad("loading");
    setRound((n) => n + 1);
  }, []);
  return { load, retry };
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

function Result({ figures }: { figures: Figures }) {
  return (
    <>
      <dl className="grid min-w-0 grid-cols-1 gap-3 tablet:grid-cols-3">
        <Figure label="Listening now" value={figures.now.toLocaleString()} />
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
    </>
  );
}

export function ListeningReport() {
  const [days, setDays] = useState("7");
  const { load, retry } = useFigures(days);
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
        <Result figures={load} />
      )}
    </div>
  );
}
