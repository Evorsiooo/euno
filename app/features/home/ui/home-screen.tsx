import { useEffect, type ReactNode } from "react";
import type { HomeBlockId } from "../../../../core";
import { useStation } from "../../../entities/station/station";
import { Skeleton } from "../../../shared/ui/loading";
import { PublicColumn } from "../../../shared/ui/public-page";
import { HOME_FALLBACK, homeFromAnswer, nowFromAnswer, type HomeSettings, type OnAirNow } from "../model/homeModel";
import { useVisibleRead, type Read } from "../model/useVisibleRead";
import { Links, LiveBanner, NowHero, Recent, UpNext } from "./blocks";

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
  /** After the station's own blocks: what optional modules add. */
  readonly below?: ReactNode;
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

function Blocks({ settings, heard = null, onRead, play, scheduleLink, cardRef, onOpenPlayer }: Props & { settings: HomeSettings }) {
  const { read, retry } = useNowPlaying(settings);
  const now = withHeard(read, heard);
  useTellRead(read, onRead);
  const track = now.status === "ready" ? (now.value.title ?? "") : "";
  const artist = now.status === "ready" ? now.value.artist : "";
  const offAir = now.status === "ready" && now.value.offAir;
  const block: Record<HomeBlockId, () => ReactNode> = {
    live: () => <LiveBanner key="live" />,
    nowPlaying: () => <NowHero key="nowPlaying" read={now} retry={retry} play={play} cardRef={cardRef} onOpen={onOpenPlayer} />,
    upNext: () => <UpNext key="upNext" scheduleLink={scheduleLink} />,
    recent: () => <Recent key="recent" track={track} artist={artist} firstRun={offAir} />,
    links: () => <Links key="links" links={settings.links} />,
  };
  return <>{settings.blocks.filter((entry) => entry.enabled).map((entry) => block[entry.id]())}</>;
}

/** The public Home (ux-spec 3.2): the blocks the station switched on, in its order. */
export function HomeScreen(props: Props) {
  const { tagline, requestTimeoutSeconds } = useStation();
  // If the settings cannot be read, the blocks show in their starting order.
  const { read } = useVisibleRead({ path: "/api/station-settings", parse: homeFromAnswer, waitMs: () => null, timeoutSeconds: requestTimeoutSeconds });
  return (
    <PublicColumn className="!gap-5 tablet:!gap-10">
      <h1 className="sr-only">Home</h1>
      {tagline === "" ? null : <p className="max-w-190 font-display text-body font-semibold break-anywhere tablet:text-title">{tagline}</p>}
      <div className="flex min-w-0 flex-wrap items-start gap-x-12 gap-y-10">
        {read.status === "loading" ? (
          <div role="status" aria-label="Loading home" className="flex w-full flex-col gap-2">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-6 w-full" />
          </div>
        ) : (
          <Blocks settings={read.status === "ready" ? read.value : HOME_FALLBACK} {...props} />
        )}
        {props.below === undefined ? null : <div className="home-modules w-full min-w-0">{props.below}</div>}
      </div>
    </PublicColumn>
  );
}
