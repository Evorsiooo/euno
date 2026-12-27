import { useEffect, type ReactNode } from "react";
import type { HomeBlockId } from "../../../../core";
import { useStation } from "../../../entities/station/station";
import { Skeleton } from "../../../shared/ui/loading";
import { Button } from "../../../shared/ui/button";
import { StationBrand } from "../../../shared/ui/station-brand";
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

/** Who the station is: its logo or name, and its tagline. */
function Identity() {
  const { name, tagline, logoUrl, logoDarkUrl, wideLogoUrl, wideLogoDarkUrl } = useStation();
  const hasLogo = logoUrl !== null || wideLogoUrl !== null;
  return (
    <>
      {hasLogo ? (
        <div className="flex max-w-full min-w-0 rounded-surface bg-canvas px-4 py-2 text-left text-fg">
          <StationBrand station={{ name, logoUrl, logoDarkUrl, wideLogoUrl, wideLogoDarkUrl }} />
        </div>
      ) : (
        <p aria-hidden="true" className="max-w-full min-w-0 font-display text-heading font-bold break-anywhere uppercase tablet:text-stage">
          {name}
        </p>
      )}
      {tagline === "" ? null : <p className="stage-tagline max-w-190 min-w-0 font-display text-body font-semibold break-anywhere tablet:text-title">{tagline}</p>}
    </>
  );
}

/** The top of the page when the stage is not there, or has the station's own blocks above it: the name must still be first. */
function Masthead() {
  return (
    <div className="flex w-full min-w-0 flex-col items-center gap-3 bg-accent px-16 pt-6 pb-6 text-center text-accent-fg">
      <Identity />
    </div>
  );
}

/** What is on air and Play, centred on a field of the station's colour, under who the station is. */
function Stage({ identity, banner, onMore, children }: { identity: boolean; banner: ReactNode; onMore: () => void; children: ReactNode }) {
  return (
    <div className="stage flex w-full min-w-0 flex-col items-center gap-3 bg-accent px-4 pt-16 pb-4 text-center text-accent-fg tablet:gap-5 tablet:px-8 tablet:pb-6">
      {identity ? <Identity /> : null}
      {banner}
      <div className="flex w-full min-w-0 flex-1 flex-col items-center justify-center">{children}</div>
      <Button variant="quiet" onClick={onMore} className="!text-accent-fg">
        Scroll for more
      </Button>
    </div>
  );
}

const AFTER_STAGE = "after-stage";
const scrollPastStage = () => document.getElementById(AFTER_STAGE)?.scrollIntoView({ block: "start" });

/** Where the station's blocks go: around the stage, which also carries the live notice. */
function placing(settings: HomeSettings) {
  const enabled = settings.blocks.filter((entry) => entry.enabled).map((entry) => entry.id);
  const at = enabled.indexOf("nowPlaying");
  const stage = at >= 0;
  // Blocks the station put before Now playing stay above the stage.
  const before = stage ? enabled.slice(0, at).filter((id) => id !== "live") : [];
  const after = stage ? enabled.slice(at + 1).filter((id) => id !== "live") : enabled;
  // With Now playing first, the stage itself says who the station is.
  return { stage, before, after, onTop: stage && before.length === 0, live: enabled.includes("live") };
}

function Blocks({ settings, heard = null, onRead, play, scheduleLink, cardRef, onOpenPlayer, below }: Props & { settings: HomeSettings }) {
  const { read, retry } = useNowPlaying(settings);
  const now = withHeard(read, heard);
  useTellRead(read, onRead);
  const track = now.status === "ready" ? (now.value.title ?? "") : "";
  const artist = now.status === "ready" ? now.value.artist : "";
  const offAir = now.status === "ready" && now.value.offAir;
  const block: Record<HomeBlockId, () => ReactNode> = {
    live: () => <LiveBanner key="live" />,
    nowPlaying: () => null,
    upNext: () => <UpNext key="upNext" scheduleLink={scheduleLink} />,
    recent: () => <Recent key="recent" track={track} artist={artist} firstRun={offAir} />,
    links: () => <Links key="links" links={settings.links} />,
  };
  const { onTop, live, stage, before, after } = placing(settings);
  return (
    <>
      {onTop ? null : <Masthead />}
      {before.length === 0 ? null : <Column>{before.map((id) => block[id]())}</Column>}
      {stage ? (
        <Stage identity={onTop} banner={live ? <LiveBanner /> : null} onMore={scrollPastStage}>
          <NowHero read={now} retry={retry} play={play} cardRef={cardRef} onOpen={onOpenPlayer} />
        </Stage>
      ) : null}
      <div id={AFTER_STAGE}>
        <Column>
          {after.map((id) => block[id]())}
          {below === undefined ? null : <div className="home-modules w-full min-w-0">{below}</div>}
        </Column>
      </div>
    </>
  );
}

function Column({ children }: { children: ReactNode }) {
  return (
    <PublicColumn>
      <div className="flex min-w-0 flex-wrap items-start gap-x-12 gap-y-10">{children}</div>
    </PublicColumn>
  );
}

/** The top of the public page (ux-spec 3.2): the blocks the station switched on, in its order. */
export function HomeScreen(props: Props) {
  const { name, requestTimeoutSeconds } = useStation();
  // If the settings cannot be read, the blocks show in their starting order.
  const { read } = useVisibleRead({ path: "/api/station-settings", parse: homeFromAnswer, waitMs: () => null, timeoutSeconds: requestTimeoutSeconds });
  return (
    <div className="flex w-full min-w-0 flex-col">
      <h1 className="sr-only">{name}</h1>
      {read.status === "loading" ? (
        <div role="status" aria-label="Loading home" className="stage flex w-full flex-col justify-center gap-3 bg-accent px-4">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-6 w-full" />
        </div>
      ) : (
        <Blocks settings={read.status === "ready" ? read.value : HOME_FALLBACK} {...props} />
      )}
    </div>
  );
}
