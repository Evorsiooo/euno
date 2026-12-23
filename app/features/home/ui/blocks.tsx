import type { ReactNode } from "react";
import type { HomeLink } from "../../../../core";
import { Button } from "../../../shared/ui/button";
import { useStation } from "../../../entities/station/station";
import { Group, Row, Rows } from "../../../shared/ui/group";
import { Box, Cover } from "../../../shared/ui/media";
import { StatusBadge } from "../../../shared/ui/status-badge";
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
    <div role="status" className="flex min-w-0 flex-wrap items-center gap-2 rounded-surface border border-line bg-surface p-3">
      <StatusBadge signal="on-air">Live</StatusBadge>
      <p className="min-w-0 font-semibold break-anywhere">A DJ is live now.</p>
    </div>
  );
}

/** The cover and names of the track on air. */
function HeroTrack({ now }: { now: OnAirNow }) {
  return (
    <>
      <Cover url={now.coverUrl} size="hero" />
      <span className="flex min-w-0 flex-1 basis-28 flex-col gap-1">
        <span className="text-title font-semibold break-anywhere">{now.offAir ? "This station is not on air yet." : (now.title ?? "Playing now")}</span>
        {now.offAir || now.artist === "" ? null : <span className="font-normal break-anywhere text-fg-muted">{now.artist}</span>}
      </span>
    </>
  );
}

type NowHeroProps = {
  read: Read<OnAirNow>;
  retry: () => void;
  play: ReactNode;
  cardRef?: (card: HTMLElement | null) => void | (() => void);
  onOpen?: () => void;
};

/** The largest block: what is on air, with Play (handed in, since this feature knows no player). Pressing the track opens the player's view of it. */
export function NowHero({ read, retry, play, cardRef, onOpen }: NowHeroProps) {
  return (
    <Block title="Now playing" read={read} retry={retry}>
      {(now) => (
        <div ref={cardRef} className="min-w-0">
          <Box className="flex-wrap gap-4">
            {now.offAir || onOpen === undefined ? (
              <HeroTrack now={now} />
            ) : (
              <Button variant="quiet" onClick={onOpen} className="!h-auto !justify-start !text-fg min-w-0 flex-1 basis-60 flex-wrap gap-4 !px-0 text-left">
                <HeroTrack now={now} />
                <VisuallyHidden>. Open now playing</VisuallyHidden>
              </Button>
            )}
            {now.offAir ? null : play}
          </Box>
        </div>
      )}
    </Block>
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
    <Block title="Up next" action={scheduleLink} read={read} retry={retry}>
      {(shows) => (
        <Rows>
          {shows.map((show) => (
            <Row key={show.key} title={show.title} detail={show.hosts.length === 0 ? "" : `With ${show.hosts.join(", ")}`} end={time(show.startUtcMs, true)} />
          ))}
        </Rows>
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
    return firstRun ? <p className="min-w-0 rounded-surface border border-line bg-surface px-3.5 py-2.5 break-anywhere text-fg-muted">Nothing has played yet.</p> : null;
  }
  return (
    <Block title="Recently played" read={shown} retry={retry}>
      {(entries) => (
        <Rows>
          {entries.map((entry) => (
            <Row key={entry.startedAtUtcMs} lead={<Cover url={null} />} title={entry.title} detail={entry.artist} end={time(entry.startedAtUtcMs, false)} />
          ))}
        </Rows>
      )}
    </Block>
  );
}

/** The station's own links, shown as plain text. Their addresses were checked when read. */
export function Links({ links }: { links: readonly HomeLink[] }) {
  if (links.length === 0) return null;
  return (
    <Group title="Links">
      <Rows>
        {links.map((link) => (
          <li key={`${link.url} ${link.label}`} className="min-w-0 border-b border-line px-3.5 py-1 last:border-b-0">
            <a href={link.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-touch items-center break-anywhere underline">
              {link.label}
            </a>
          </li>
        ))}
      </Rows>
    </Group>
  );
}
