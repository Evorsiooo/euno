import { useEffect, useMemo, type ReactNode } from "react";
import type { TimelineItem } from "../../../../core";
import { useStation } from "../../../entities/station/station";
import { Button, IconButton } from "../../../shared/ui/button";
import { Dialog } from "../../../shared/ui/dialog";
import { VisuallyHidden } from "../../../shared/ui/visually-hidden";
import { Artwork } from "../../../shared/ui/station-art";
import { onNowPlayingRequest, useCardInSight } from "../model/barYield";
import { togglePlayback, useListenerActivity } from "../model/controls";
import { attachMediaSession, type MediaInfo } from "../model/mediaSession";
import { currentSession, ensureSession, setPlayerVolume, toggleMute, trackInfoFor, useDeskTrack, usePlayerAvailable, usePlayerPreview, usePlayerChecking, usePlayerSnapshot, usePlayerVolume, setPlayerQuality, usePlayerQuality } from "../model/runtime";
import { barMode, showsPause, voiceWords } from "../model/wording";
import { useNowPlayingHistory } from "./use-now-playing-history";
import { NowPlayingView, type PlayerView } from "./now-playing-view";
import { useStillScreen } from "../model/look";
import { useSecondTick, VoiceLine, type VoiceControls } from "./voice-line";

export { NowPlayingView, type PlayerView } from "./now-playing-view";
export { VoiceLine, type VoiceControls } from "./voice-line";

const NO_VOICE: VoiceControls = { status: "off", isBlocked: () => false, resume: () => undefined };

function Cover({ url, seed }: { url: string | null; seed: string }) {
  return (
    <span className="flex size-14 shrink-0 overflow-hidden rounded-control" aria-hidden="true">
      <Artwork url={url} seed={seed} className="size-full" />
    </span>
  );
}

const barTitle = (view: PlayerView): string => (view.available ? view.title : "This station is not on air yet.");

function barLine(view: PlayerView, mode: string): { artist: string; mode: string } {
  if (view.checking) return { artist: "", mode: "Connecting" };
  if (!view.available) return { artist: "", mode: "" };
  // Before the first press nothing is paused: the line says who is on, or what to do.
  if (view.fresh === true) return { artist: view.artist, mode: view.artist === "" ? "Press Play to listen" : "" };
  return { artist: view.artist, mode };
}

/** A song's name keeps to one line in the bar, so the bar never grows over the page; Now playing shows it in full. */
function BarWords({ view, mode }: { view: PlayerView; mode: string }) {
  const line = barLine(view, mode);
  return (
    <span className="flex min-w-0 flex-1 flex-col">
      <span className={`min-w-0 text-body font-semibold ${view.available ? "truncate" : "break-anywhere"}`}>{barTitle(view)}</span>
      <span className="flex min-w-0 text-caption text-fg-muted">
        {line.artist === "" ? null : <span className="truncate">{line.artist}</span>}
        <span className="shrink-0 whitespace-pre">{line.artist === "" || line.mode === "" ? line.mode : ` · ${line.mode}`}</span>
      </span>
    </span>
  );
}

/** The bar at the bottom of every Public screen. Pure: it shows what it is given. */
export function PlayerBarView({ view, voice, isAdmin = false, onToggle, onOpen }: { view: PlayerView; voice: VoiceControls; isAdmin?: boolean; onToggle: () => void; onOpen: () => void }) {
  const pause = showsPause(view.status, view.wantsPlay);
  return (
    <section aria-label="Player" className="min-w-0 border-t-4 border-accent bg-surface px-4 py-2 pb-safe shadow-overlay">
      <div className="bar-row flex min-w-0 items-center gap-3">
        <Button variant="quiet" onClick={onOpen} className="!justify-start !text-fg min-w-0 flex-1 gap-3 !px-0 text-left">
          <span className="sr-only">Open now playing: </span>
          <Cover url={view.coverUrl} seed={view.title} />
          <BarWords view={view} mode={barMode(view.status, voice.status)} />
        </Button>
        {view.status === "failed" ? (
          <Button variant="primary" onClick={onToggle}>
            Try again
          </Button>
        ) : (
          <IconButton label={pause ? "Pause" : "Play"} icon={pause ? "pause" : "play"} variant="primary" size="primary" className="!rounded-pill" onClick={onToggle} disabled={(!view.available || view.checking) && !view.wantsPlay} />
        )}
      </div>
      {isAdmin && !view.available && !view.checking ? (
        <p className="pt-1 text-caption">
          <a href="/admin" className="text-fg-muted underline">
            Finish setup
          </a>
        </p>
      ) : null}
      <VoiceLine voice={voice} className="pt-1" />
    </section>
  );
}

function progressOf(current: TimelineItem | null, still: boolean): PlayerView["progress"] {
  if (current !== null && still) return { elapsedMs: null, totalMs: current.durationMs };
  const serverNow = currentSession()?.serverNow() ?? null;
  if (current === null || serverNow === null) return null;
  return { elapsedMs: Math.max(0, serverNow - current.startUtcMs), totalMs: current.durationMs };
}

/** The text of a track, with `null` for each part the station did not give. */
function textParts(info: ReturnType<typeof trackInfoFor>): { title: string | null; artist: string | null; album: string | null; cover: string | null } {
  return { title: info?.title ?? null, artist: info?.artist ?? null, album: info?.album ?? null, cover: info?.coverUrl ?? null };
}

/** Builds what the views show from the player's state and the station's name. */
function useView(stationName: string): { view: PlayerView; media: MediaInfo | null } {
  const snap = usePlayerSnapshot();
  const available = usePlayerAvailable();
  const checking = usePlayerChecking();
  const still = useStillScreen();
  useSecondTick(snap.current !== null && !still);
  const desk = useDeskTrack();
  const preview = usePlayerPreview();
  // Nothing was played yet in this visit.
  const fresh = snap.status === "idle" && snap.current === null;
  const { title, artist, album, cover } = textParts(desk ?? (fresh ? preview : trackInfoFor(snap.current)));
  const view: PlayerView = {
    fresh,
    status: snap.status,
    wantsPlay: snap.wantsPlay,
    available,
    checking,
    title: title ?? stationName,
    artist: artist ?? "",
    album: album ?? "",
    coverUrl: cover,
    // The schedule's progress is not that of a track on the DJ's decks.
    progress: desk === null ? progressOf(snap.current, still) : null,
  };
  // Rebuilt only when the text changes, so the system media controls are not redrawn every second.
  const media = useMemo<MediaInfo | null>(
    () => (title === null || fresh ? null : { title, artist: artist ?? "", album: album ?? "", artworkUrl: cover ?? null }),
    [fresh, title, artist, album, cover],
  );
  return { view, media };
}

/** States the Home card does not show, so the bar stays to say them. */
const TROUBLE: readonly PlayerView["status"][] = ["failed", "recovering", "unlocking", "paused_idle"];

/** Whether the bar would only repeat the Home card that is in sight. */
function useRepeatsCard(view: PlayerView, voice: VoiceControls, isAdmin: boolean): boolean {
  const inSight = useCardInSight();
  return inSight && !TROUBLE.includes(view.status) && voiceWords(voice.status) === null && !(isAdmin && !view.available);
}

/** The persistent player for the Public frame: the bar, the Now playing dialog, the idle question, the system media controls. */
export function PlayerBar({ voice = NO_VOICE, isAdmin = false, live = false, below }: { voice?: VoiceControls; isAdmin?: boolean; live?: boolean; below?: ReactNode }) {
  const { name } = useStation();
  const { view: heard, media: info } = useView(name);
  // While a DJ is live the station's music is part of their show, so it is not called Auto-DJ.
  const view: PlayerView = live && (heard.status === "playing" || heard.status === "crossfading") ? { ...heard, status: "live" } : heard;
  const snap = usePlayerSnapshot();
  const volume = usePlayerVolume();
  const quality = usePlayerQuality();
  const [open, setOpen] = useNowPlayingHistory();

  useEffect(() => {
    const media = attachMediaSession(navigator, (init) => new MediaMetadata(init), {
      play: () => ensureSession()?.play(),
      pause: () => ensureSession()?.pause(),
    });
    media.show(info);
    media.setPlaying(showsPause(view.status, view.wantsPlay));
    return media.detach;
  }, [info, view.status, view.wantsPlay]);

  useListenerActivity();
  useEffect(() => onNowPlayingRequest(() => setOpen(true)), [setOpen]);
  const repeats = useRepeatsCard(view, voice, isAdmin);

  const onToggle = (): void => {
    // A press is the tap a browser waits for before it plays a voice that arrived by itself.
    voice.resume();
    togglePlayback(view.status, view.wantsPlay);
  };
  return (
    <>
      {repeats ? null : <PlayerBarView view={view} voice={voice} isAdmin={isAdmin} onToggle={onToggle} onOpen={() => setOpen(true)} />}
      <VisuallyHidden>
        <span role="status">{info === null ? "" : `Now playing: ${info.title}${info.artist === "" ? "" : ` by ${info.artist}`}`}</span>
      </VisuallyHidden>
      <Dialog open={open} onOpenChange={setOpen} title="Now playing" closeLabel="Close">
        <NowPlayingView view={view} voice={voice} volume={volume} onVolume={setPlayerVolume} onMute={toggleMute} onToggle={onToggle} quality={quality} onQuality={setPlayerQuality} />
        {below}
      </Dialog>
      <Dialog open={snap.idlePrompt} onOpenChange={(next) => { if (!next) currentSession()?.pause(); }} title="Are you still listening?" closeLabel="Stop">
        <Button variant="primary" size="primary" onClick={() => currentSession()?.confirmListening()}>
          Keep listening
        </Button>
      </Dialog>
    </>
  );
}
