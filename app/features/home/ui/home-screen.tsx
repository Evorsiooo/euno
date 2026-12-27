import { useEffect, type ReactNode } from "react";
import type { HomeBlockId } from "../../../../core";
import { useStation } from "../../../entities/station/station";
import { Skeleton } from "../../../shared/ui/loading";
import { StationBrand } from "../../../shared/ui/station-brand";
import { HOME_FALLBACK, homeFromAnswer, nowFromAnswer, type HomeSettings, type OnAirNow } from "../model/homeModel";
import { useVisibleRead, type Read } from "../model/useVisibleRead";
import { Links, LiveBanner, playerParts, Recent, UpNext } from "./blocks";
import { ShowCards, Timeline } from "./schedule-views";

function useNowPlaying(settings: HomeSettings) {
  const { requestTimeoutSeconds } = useStation();
  return useVisibleRead<OnAirNow>({
    path: "/api/now-playing",
    parse: nowFromAnswer,
    isQuiet: (now) => now.offAir,
    // Doubled for each answer that finds nothing on air, so a page left open off air costs next to nothing.
    waitMs: (_, quiet) => Math.min(settings.refreshMs * 2 ** Math.max(0, quiet - 1), Math.max(settings.refreshMs, settings.offAirMaxMs)),
    timeoutSeconds: requestTimeoutSeconds,
  });
}

/** The player's track, when it knows one, in place of the one last read. */
type Heard = { readonly title: string | null; readonly artist: string | null; readonly coverUrl: string | null } | null;

function withHeard(read: Read<OnAirNow>, heard: Heard): Read<OnAirNow> {
  if (read.status !== "ready" || read.value.offAir || heard === null || heard.title === null) return read;
  return { status: "ready", value: { ...read.value, title: heard.title, artist: heard.artist ?? "", coverUrl: heard.coverUrl } };
}

type Props = {
  readonly heard?: Heard;
  /** Told what this page read is on air, and `null` when it does not know or the page goes. */
  readonly onRead?: (track: Heard) => void;
  readonly play: ReactNode;
  /** Handed the Now playing card, so whoever repeats it can tell when it is in sight. */
  readonly cardRef?: (card: HTMLElement | null) => void | (() => void);
  /** Opens the player's own view of the track on air. */
  readonly onOpenPlayer?: () => void;
  readonly scheduleLink: ReactNode;
  /** Lays the page out from its parts. */
  readonly design: (parts: HomeParts) => ReactNode;
};

/** The parts of the public page that this screen knows. A design places them (`modules/clientTypes.ts`). */
export type HomeParts = {
  readonly name: string;
  readonly tagline: string;
  readonly logo: ReactNode;
  readonly live: ReactNode;
  readonly player: ReturnType<typeof playerParts> | null;
  readonly before: readonly { readonly id: HomeBlockId; readonly node: ReactNode }[];
  readonly after: readonly { readonly id: HomeBlockId; readonly node: ReactNode }[];
  readonly timeline: ReactNode;
  readonly showCards: ReactNode;
};

/** Hands what was read to whoever else names the track on air. */
function useTellRead(read: Read<OnAirNow>, onRead: Props["onRead"]): void {
  const own = read.status === "ready" && !read.value.offAir ? read.value : null;
  const title = own?.title ?? null;
  const artist = own?.artist ?? "";
  const coverUrl = own?.coverUrl ?? null;
  useEffect(() => {
    onRead?.(title === null ? null : { title, artist, coverUrl });
    return () => onRead?.(null);
  }, [onRead, title, artist, coverUrl]);
}

/** The player as the first step of the day's line. */
function NowRow({ parts }: { parts: ReturnType<typeof playerParts> }) {
  return (
    <section aria-label="Now playing" className="flex min-w-0 flex-wrap items-center gap-4">
      <div className="w-24 shrink-0 tablet:w-40">{parts.cover}</div>
      <div className="min-w-0 flex-1 basis-32">{parts.line}</div>
      {parts.play}
    </section>
  );
}

/** Where the station's blocks go around the player, and whether the live notice shows. */
function placing(settings: HomeSettings) {
  const enabled = settings.blocks.filter((entry) => entry.enabled).map((entry) => entry.id);
  const at = enabled.indexOf("nowPlaying");
  const listed = (ids: readonly HomeBlockId[]) => ids.filter((id) => id !== "live" && id !== "nowPlaying");
  return {
    player: at >= 0,
    before: listed(at >= 0 ? enabled.slice(0, at) : []),
    after: listed(at >= 0 ? enabled.slice(at + 1) : enabled),
    live: enabled.includes("live"),
  };
}

function Blocks({ settings, heard = null, onRead, play, scheduleLink, cardRef, onOpenPlayer, design }: Props & { settings: HomeSettings }) {
  const station = useStation();
  const { read, retry } = useNowPlaying(settings);
  const now = withHeard(read, heard);
  useTellRead(read, onRead);
  const track = now.status === "ready" ? (now.value.title ?? "") : "";
  const artist = now.status === "ready" ? now.value.artist : "";
  const offAir = now.status === "ready" && now.value.offAir;
  const block = (id: HomeBlockId) => ({
    id,
    node:
      id === "upNext" ? (
        <UpNext key={id} scheduleLink={scheduleLink} />
      ) : id === "recent" ? (
        <Recent key={id} track={track} artist={artist} firstRun={offAir} />
      ) : (
        <Links key={id} links={settings.links} />
      ),
  });
  const { live, player, before, after } = placing(settings);
  const parts = player ? playerParts({ read: now, retry, play, cardRef, onOpen: onOpenPlayer }) : null;
  const { name, tagline, logoUrl, logoDarkUrl, wideLogoUrl, wideLogoDarkUrl } = station;
  const hasLogo = logoUrl !== null || wideLogoUrl !== null;
  return design({
    name,
    tagline,
    logo: hasLogo ? <StationBrand station={{ name, logoUrl, logoDarkUrl, wideLogoUrl, wideLogoDarkUrl }} /> : null,
    live: live ? <LiveBanner /> : null,
    player: parts,
    before: before.map(block),
    after: after.map(block),
    timeline: <Timeline now={parts === null ? null : <NowRow parts={parts} />} />,
    showCards: <ShowCards scheduleLink={scheduleLink} />,
  });
}

/** The top of the public page (ux-spec 3.2): reads the station's choice of blocks and hands their parts to its design. */
export function HomeScreen(props: Props) {
  const { name, requestTimeoutSeconds } = useStation();
  // If the settings cannot be read, the blocks show in their starting order.
  const { read } = useVisibleRead({ path: "/api/station-settings", parse: homeFromAnswer, waitMs: () => null, timeoutSeconds: requestTimeoutSeconds });
  return (
    <div className="flex w-full min-w-0 flex-col">
      <h1 className="sr-only">{name}</h1>
      {read.status === "loading" ? (
        <div role="status" aria-label="Loading home" className="stage flex w-full flex-col justify-center gap-3 px-4">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-6 w-full" />
        </div>
      ) : (
        <Blocks settings={read.status === "ready" ? read.value : HOME_FALLBACK} {...props} />
      )}
    </div>
  );
}
