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

type NowHeroProps = {
  read: Read<OnAirNow>;
  retry: () => void;
  play: ReactNode;
  cardRef?: (card: HTMLElement | null) => void | (() => void);
  onOpen?: () => void;
};

/**
 * The player in the middle of the stage: the sleeve on its record, Play, and the name of what is on air (Play is handed
 * in, since this feature knows no player). Pressing the name opens the player's view of it.
 */
export function NowHero({ read, retry, play, cardRef, onOpen }: NowHeroProps) {
  return (
    <section aria-label="Now playing" className="flex w-full min-w-0 flex-col items-center">
      {read.status === "loading" ? (
        <div role="status" aria-label="Loading Now playing" className="flex w-full flex-col gap-3">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-6 w-full" />
        </div>
      ) : read.status === "error" ? (
        <ErrorState compact title="Could not load this." action={<Button onClick={retry}>Try again</Button>}>
          Try again.
        </ErrorState>
      ) : (
        <div className="flex w-full min-w-0 flex-col items-center gap-3 tablet:gap-4">
          <div className="stage-player">
            <Record />
            <Artwork url={read.value.coverUrl} seed={read.value.title ?? "off air"} className="stage-cover rounded-surface shadow-overlay" />
            {read.value.offAir ? null : (
              <div ref={cardRef} className="stage-play rounded-pill shadow-overlay">
                {play}
              </div>
            )}
          </div>
          <h2 className="flex min-w-0 items-center gap-2 text-label font-bold uppercase">
            <span aria-hidden="true" className={cx("size-2.5 shrink-0 rounded-pill", read.value.offAir ? "border border-current" : "bg-current")} />
            Now playing
          </h2>
          {read.value.offAir || onOpen === undefined ? (
            <HeroWords now={read.value} />
          ) : (
            <Button variant="quiet" onClick={onOpen} className="stage-words !h-auto w-full !px-0 !text-accent-fg">
              <HeroWords now={read.value} />
              <VisuallyHidden>. Open now playing</VisuallyHidden>
            </Button>
          )}
        </div>
      )}
    </section>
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
