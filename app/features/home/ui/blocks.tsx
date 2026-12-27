import { EmptyState, ErrorState } from "../../../shared/ui/states";
import type { ReactNode } from "react";
import type { HomeLink } from "../../../../core";
import { Button } from "../../../shared/ui/button";
import { useStation } from "../../../entities/station/station";
import { Skeleton } from "../../../shared/ui/loading";
import { PublicSection } from "../../../shared/ui/public-page";
import { Artwork, StationArt } from "../../../shared/ui/station-art";
import { cx } from "../../../shared/ui/cx";
import { VisuallyHidden } from "../../../shared/ui/visually-hidden";
import { liveFromAnswer, recentFromAnswer, upNextFromAnswer, type OnAirNow } from "../model/homeModel";
import { useVisibleRead, type Read } from "../model/useVisibleRead";
import { Block } from "./block";

export const time = (ms: number, withDay: boolean) =>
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
    <div role="status" className="live-strip flex w-full min-w-0 flex-wrap items-center gap-3 rounded-surface bg-on-air px-4 py-3 text-on-air-fg">
      <span aria-hidden="true" className="size-3 shrink-0 rounded-pill bg-on-air-fg motion-pulse" />
      <span className="font-display text-title font-bold uppercase">Live</span>
      <p className="min-w-0 font-semibold break-anywhere">A DJ is live now.</p>
    </div>
  );
}

/** The names of the track on air, very large. */
function HeroWords({ now }: { now: OnAirNow }) {
  return (
    <span className="flex w-full min-w-0 flex-col items-center gap-2">
      <span className="max-w-full font-display text-stage font-bold break-anywhere">{now.offAir ? "This station is not on air yet." : (now.title ?? "Playing now")}</span>
      {now.offAir || now.artist === "" ? null : <span className="max-w-full text-title font-normal break-anywhere">{now.artist}</span>}
    </span>
  );
}

/** A record behind the sleeve. It turns while the station plays (index.css). */
function Record() {
  return (
    <svg aria-hidden="true" viewBox="0 0 100 100" className="stage-record" fill="none" stroke="currentColor">
      <circle cx="50" cy="50" r="49" fill="currentColor" stroke="none" opacity="0.14" />
      {[48, 45, 42, 39].map((r) => (
        <circle key={r} cx="50" cy="50" r={r} strokeWidth="0.4" opacity="0.55" />
      ))}
      <path d="M50 4a46 46 0 0 1 32.5 13.5M50 96a46 46 0 0 1-32.5-13.5" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

type PlayerProps = {
  read: Read<OnAirNow>;
  retry: () => void;
  play: ReactNode;
  cardRef?: (card: HTMLElement | null) => void | (() => void);
  onOpen?: () => void;
};

/** What a design draws the player with. Each part copes with loading and failure, so a design only places them. */
export function playerParts({ read, retry, play, cardRef, onOpen }: PlayerProps) {
  if (read.status !== "ready") {
    const notice =
      read.status === "loading" ? (
        <div role="status" aria-label="Loading Now playing" className="flex w-full flex-col gap-3">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-6 w-full" />
        </div>
      ) : (
        <ErrorState compact title="Could not load this." action={<Button onClick={retry}>Try again</Button>}>
          Try again.
        </ErrorState>
      );
    return { turntable: null, cover: null, play: null, words: notice, line: notice };
  }
  const now = read.value;
  const art = (className: string) => <Artwork url={now.coverUrl} seed={now.title ?? "off air"} className={className} />;
  const button = now.offAir ? null : play;
  const open = now.offAir ? undefined : onOpen;
  return {
    /** The sleeve on its record, with Play on it. */
    turntable: (
      <div className="stage-player">
        <span className="stage-turn">
          <Record />
        </span>
        {art("stage-cover rounded-surface shadow-overlay")}
        {button === null ? null : (
          <div ref={cardRef} className="stage-play rounded-pill shadow-overlay">
            {button}
          </div>
        )}
      </div>
    ),
    cover: art("aspect-square w-full rounded-surface shadow-overlay"),
    play: button === null ? null : (
      <div ref={cardRef} className="shrink-0 rounded-pill">
        {button}
      </div>
    ),
    words: (
      <>
        <OnAirLabel offAir={now.offAir} />
        <Opening onOpen={open} className="w-full">
          <HeroWords now={now} />
        </Opening>
      </>
    ),
    line: (
      <div className="flex min-w-0 flex-col items-start text-left">
        <OnAirLabel offAir={now.offAir} />
        <Opening onOpen={open} className="max-w-full !text-left">
          <span className="flex min-w-0 flex-col items-start">
            <span className="max-w-full font-display text-title font-bold break-anywhere">{now.offAir ? "This station is not on air yet." : (now.title ?? "Playing now")}</span>
            {now.offAir || now.artist === "" ? null : <span className="max-w-full font-normal break-anywhere">{now.artist}</span>}
          </span>
        </Opening>
      </div>
    ),
  };
}

function OnAirLabel({ offAir }: { offAir: boolean }) {
  return (
    <h2 className="flex min-w-0 items-center gap-2 text-label font-bold uppercase">
      <span aria-hidden="true" className={cx("size-2.5 shrink-0 rounded-pill", offAir ? "border border-current" : "bg-current")} />
      Now playing
    </h2>
  );
}

/** Pressing the name of what is on air opens the player's view of it. */
function Opening({ onOpen, className, children }: { onOpen: (() => void) | undefined; className: string; children: ReactNode }) {
  if (onOpen === undefined) return <>{children}</>;
  return (
    <Button variant="quiet" onClick={onOpen} className={cx("stage-words !h-auto !px-0 !text-inherit", className)}>
      {children}
      <VisuallyHidden>. Open now playing</VisuallyHidden>
    </Button>
  );
}

/** The next scheduled shows. With none, the block hides itself. */
export function UpNext({ scheduleLink }: { scheduleLink: ReactNode }) {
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
    <Block title="Up next" action={scheduleLink} read={read} retry={retry} className="flex-1 basis-90">
      {(shows) => (
        <ul className="flex min-w-0 flex-col">
          {shows.map((show) => (
            <li key={show.key} className="flex min-w-0 items-center gap-4 border-b border-line py-3">
              <span className="min-w-18 shrink-0 font-display text-title font-bold tabular-nums">{time(show.startUtcMs, true)}</span>
              <span className="flex min-w-0 flex-col">
                <span className="min-w-0 font-semibold break-anywhere">{show.title}</span>
                {show.hosts.length === 0 ? null : <span className="min-w-0 text-caption break-anywhere text-fg-muted">With {show.hosts.join(", ")}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Block>
  );
}

/** The last tracks. Read again when the track on air changes; with none, the block hides itself (the first run says so elsewhere). */
export function Recent({ track, artist, firstRun }: { track: string; artist: string; firstRun: boolean }) {
  const { requestTimeoutSeconds } = useStation();
  const { read, retry } = useVisibleRead({ path: "/api/history/recent", parse: recentFromAnswer, waitMs: () => null, timeoutSeconds: requestTimeoutSeconds, signal: track });
  // The newest entry is the track on air until the next one starts; it is already shown above.
  const newest = read.status === "ready" ? read.value[0] : undefined;
  const onAir = newest !== undefined && newest.title === track && newest.artist === artist;
  const shown: typeof read = read.status === "ready" && onAir ? { status: "ready", value: read.value.slice(1) } : read;
  if (shown.status === "ready" && shown.value.length === 0) {
    return firstRun ? <EmptyState compact title="Nothing has played yet." /> : null;
  }
  return (
    <Block title="Recently played" read={shown} retry={retry} className="flex-1 basis-90">
      {(entries) => (
        <ul className="flex min-w-0 flex-col">
          {entries.map((entry) => (
            <li key={entry.startedAtUtcMs} className="flex min-w-0 items-center gap-3 border-b border-line py-2">
              <StationArt seed={entry.title} className="size-12 shrink-0 rounded-control" />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="line-clamp-2 min-w-0 font-semibold break-anywhere">{entry.title}</span>
                <span className="line-clamp-1 min-w-0 text-caption break-anywhere text-fg-muted">{entry.artist}</span>
              </span>
              <span className="shrink-0 text-caption text-fg-muted tabular-nums">{time(entry.startedAtUtcMs, false)}</span>
            </li>
          ))}
        </ul>
      )}
    </Block>
  );
}

/** The station's own links, shown as plain text. Their addresses were checked when read. */
export function Links({ links }: { links: readonly HomeLink[] }) {
  if (links.length === 0) return null;
  return (
    <PublicSection title="Links" className="w-full">
      <ul className="flex min-w-0 flex-wrap gap-3 pt-4">
        {links.map((link) => (
          <li key={`${link.url} ${link.label}`} className="max-w-full min-w-0">
            <a href={link.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-touch max-w-full items-center rounded-pill border border-edge px-5 font-semibold break-anywhere hover:bg-control-hover">
              {link.label}
            </a>
          </li>
        ))}
      </ul>
    </PublicSection>
  );
}
