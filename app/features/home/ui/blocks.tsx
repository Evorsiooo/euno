import type { ReactNode } from "react";
import type { HomeLink } from "../../../../core";
import { useStation } from "../../../entities/station/station";
import { Section } from "../../../shared/ui/section";
import { StatusBadge } from "../../../shared/ui/status-badge";
import { liveFromAnswer, recentFromAnswer, upNextFromAnswer, type OnAirNow } from "../model/homeModel";
import { useVisibleRead, type Read } from "../model/useVisibleRead";
import { Block } from "./block";

const time = (ms: number, withDay: boolean) =>
  new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", ...(withDay && new Date(ms).toDateString() !== new Date().toDateString() ? { weekday: "short" } : {}) }).format(ms);

/** Shown only while a DJ is live. Asks at the pace the server gives. */
export function LiveBanner() {
  const { requestTimeoutSeconds } = useStation();
  const { read } = useVisibleRead({
    path: "/api/studio/sync?channelId=default",
    parse: liveFromAnswer,
    waitMs: (value) => (value?.nextPollSeconds ?? 60) * 1_000,
    timeoutSeconds: requestTimeoutSeconds,
  });
  // A failed or slow look shows nothing: there is nothing a visitor could do about it.
  if (read.status !== "ready" || !read.value.live) return null;
  return (
    <div role="status" className="flex min-w-0 flex-wrap items-center gap-2 border-b border-line py-3">
      <StatusBadge signal="on-air">Live</StatusBadge>
      <p className="min-w-0 font-semibold break-anywhere">A DJ is live now.</p>
    </div>
  );
}

/** The largest block: what is on air, with the same Play as the bar (handed in, since this feature knows no player). */
export function NowHero({ read, retry, play }: { read: Read<OnAirNow>; retry: () => void; play: ReactNode }) {
  return (
    <Block title="Now playing" read={read} retry={retry}>
      {(now) => (
        <div className="flex min-w-0 flex-wrap items-center gap-4">
          <span className="flex size-24 shrink-0 items-center justify-center overflow-hidden rounded-surface bg-surface-muted" aria-hidden="true">
            {now.coverUrl === null ? null : <img src={now.coverUrl} alt="" className="size-full object-cover" />}
          </span>
          <div className="flex min-w-0 flex-1 basis-40 flex-col gap-1">
            <p className="text-title font-semibold break-anywhere">{now.offAir ? "This station is not on air yet." : (now.title ?? "Playing now")}</p>
            {now.offAir || now.artist === "" ? null : <p className="break-anywhere text-fg-muted">{now.artist}</p>}
          </div>
          {now.offAir ? null : play}
        </div>
      )}
    </Block>
  );
}

function Rows({ rows }: { rows: readonly { readonly key: string; readonly when: string; readonly title: string; readonly detail: string }[] }) {
  return (
    <ul className="flex min-w-0 flex-col">
      {rows.map((row) => (
        <li key={row.key} className="flex min-w-0 gap-3 border-b border-line py-2 last:border-b-0">
          <span className="w-20 shrink-0 text-caption font-semibold tabular-nums">{row.when}</span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="font-semibold break-anywhere">{row.title}</span>
            {row.detail === "" ? null : <span className="text-caption break-anywhere text-fg-muted">{row.detail}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** The next scheduled shows. With none, the block hides itself. */
export function UpNext() {
  const { requestTimeoutSeconds } = useStation();
  const { read, retry } = useVisibleRead({
    path: "/api/schedule",
    parse: (body) => upNextFromAnswer(body, Date.now()),
    // Asked again when the first show named has started.
    waitMs: (value) => (value?.[0] === undefined ? null : Math.min(value[0].startUtcMs - Date.now() + 60_000, 86_400_000)),
    timeoutSeconds: requestTimeoutSeconds,
  });
  if (read.status === "ready" && read.value.length === 0) return null;
  return (
    <Block title="Up next" read={read} retry={retry}>
      {(shows) => <Rows rows={shows.map((show) => ({ key: show.key, when: time(show.startUtcMs, true), title: show.title, detail: show.hosts.length === 0 ? "" : `With ${show.hosts.join(", ")}` }))} />}
    </Block>
  );
}

/** The last tracks. Read again when the track on air changes; with none, the block hides itself (the first run says so elsewhere). */
export function Recent({ track, firstRun }: { track: string; firstRun: boolean }) {
  const { requestTimeoutSeconds } = useStation();
  const { read, retry } = useVisibleRead({ path: "/api/history/recent", parse: recentFromAnswer, waitMs: () => null, timeoutSeconds: requestTimeoutSeconds, signal: track });
  if (read.status === "ready" && read.value.length === 0) {
    return firstRun ? <p className="min-w-0 border-b border-line py-5 break-anywhere text-fg-muted">Nothing has played yet.</p> : null;
  }
  return (
    <Block title="Recently played" read={read} retry={retry}>
      {(entries) => <Rows rows={entries.map((entry) => ({ key: String(entry.startedAtUtcMs), when: time(entry.startedAtUtcMs, false), title: entry.title, detail: entry.artist }))} />}
    </Block>
  );
}

/** The station's own links, shown as plain text. Their addresses were checked when read. */
export function Links({ links }: { links: readonly HomeLink[] }) {
  if (links.length === 0) return null;
  return (
    <Section title="Links">
      <ul className="flex min-w-0 flex-col">
        {links.map((link) => (
          <li key={`${link.url} ${link.label}`} className="min-w-0 border-b border-line py-2 last:border-b-0">
            <a href={link.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-touch items-center break-anywhere underline">
              {link.label}
            </a>
          </li>
        ))}
      </ul>
    </Section>
  );
}
