/** Two other ways to show what is coming, for designs that draw the day or its shows larger than a list. */
import { useStation } from "../../../entities/station/station";
import { PublicSection } from "../../../shared/ui/public-page";
import { StationArt } from "../../../shared/ui/station-art";
import { upNextFromAnswer } from "../model/homeModel";
import { useVisibleRead } from "../model/useVisibleRead";
import { Block } from "./block";
import { time } from "./blocks";
import type { ReactNode } from "react";

function useComing() {
  const { requestTimeoutSeconds } = useStation();
  return useVisibleRead({
    path: "/api/schedule",
    parse: (body) => upNextFromAnswer(body, Date.now()),
    waitMs: (value) => (value?.[0] === undefined ? null : Math.min(value[0].startUtcMs - Date.now() + 60_000, 86_400_000)),
    timeoutSeconds: requestTimeoutSeconds,
  });
}

const hostsLine = (hosts: readonly string[]) => (hosts.length === 0 ? null : <span className="min-w-0 text-caption break-anywhere text-fg-muted">With {hosts.join(", ")}</span>);

/** A line through the day: what is on now, then each coming show at its time. */
export function Timeline({ now }: { now: ReactNode }) {
  const { read, retry } = useComing();
  return (
    <ol aria-label="The day" className="flex w-full min-w-0 flex-col">
      {now === null ? null : (
        <li className="flex min-w-0 gap-3">
          <span className="w-20 shrink-0 pt-4 font-bold uppercase">Now</span>
          <div className="min-w-0 flex-1 border-l-4 border-accent py-4 pl-4">{now}</div>
        </li>
      )}
      {read.status === "ready"
        ? read.value.map((show) => (
            <li key={show.key} className="flex min-w-0 gap-3">
              <span className="w-20 shrink-0 pt-4 font-display font-bold tabular-nums">{time(show.startUtcMs, true)}</span>
              <span className="flex min-w-0 flex-1 flex-col border-b border-l-4 border-b-line border-l-line py-4 pl-4">
                <span className="min-w-0 font-display text-title font-bold break-anywhere">{show.title}</span>
                {hostsLine(show.hosts)}
              </span>
            </li>
          ))
        : null}
      {read.status === "error" ? (
        <li>
          <Block title="Up next" read={read} retry={retry}>
            {() => null}
          </Block>
        </li>
      ) : null}
    </ol>
  );
}

/** The coming shows as large cards. With none, the part hides itself. */
export function ShowCards({ scheduleLink }: { scheduleLink: ReactNode }) {
  const { read, retry } = useComing();
  if (read.status === "ready" && read.value.length === 0) return null;
  if (read.status !== "ready") {
    return (
      <Block title="Coming up" read={read} retry={retry}>
        {() => null}
      </Block>
    );
  }
  return (
    <PublicSection title="Coming up" action={scheduleLink} className="w-full">
      <ul className="grid min-w-0 grid-cols-2 gap-4 pt-4 tablet:grid-cols-3">
        {read.value.map((show) => (
          <li key={show.key} className="flex min-w-0 flex-col gap-2 first:col-span-2 tablet:first:col-span-1">
            <StationArt seed={show.title} className="aspect-square w-full rounded-surface" />
            <span className="font-bold tabular-nums">{time(show.startUtcMs, true)}</span>
            <span className="min-w-0 font-display text-title font-bold break-anywhere">{show.title}</span>
            {hostsLine(show.hosts)}
          </li>
        ))}
      </ul>
    </PublicSection>
  );
}
