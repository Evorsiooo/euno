import { useEffect, useMemo, useState } from "react";
import type { PlaybackStatus, TimelineItem } from "../../../../core";
import { useStation } from "../../../entities/station/station";
import { Button, IconButton } from "../../../shared/ui/button";
import { Dialog } from "../../../shared/ui/dialog";
import { Slider } from "../../../shared/ui/slider";
import { VisuallyHidden } from "../../../shared/ui/visually-hidden";
import { attachMediaSession, setMusicAudioSession, type MediaInfo } from "../model/mediaSession";
import { currentSession, ensureSession, setPlayerVolume, trackInfoFor, usePlayerAvailable, usePlayerSnapshot, usePlayerVolume } from "../model/runtime";
import { formatClock, showsPause, statusWords, voiceWords, type VoiceState } from "../model/wording";

export type PlayerView = {
  readonly status: PlaybackStatus;
  readonly wantsPlay: boolean;
  /** `false` when the station has nothing to play yet (no source for the schedule). */
  readonly available: boolean;
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  readonly coverUrl: string | null;
  /** Elapsed and total length of the track on air, in ms, or `null`. */
  readonly progress: { readonly elapsedMs: number; readonly totalMs: number } | null;
};

function Cover({ url }: { url: string | null }) {
  return (
    <span className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-control bg-surface-muted" aria-hidden="true">
      {url === null ? null : <img src={url} alt="" className="size-full object-cover" />}
    </span>
  );
}

/** The live voice, as the widget hands it over. The player does not know how voice works. */
export type VoiceControls = {
  readonly status: VoiceState;
  readonly isBlocked: () => boolean;
  readonly resume: () => void;
};

const NO_VOICE: VoiceControls = { status: "off", isBlocked: () => false, resume: () => undefined };

/** Re-renders once a second while something on screen changes with time. */
function useSecondTick(active: boolean): void {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => tick((n) => n + 1), 1_000);
    return () => window.clearInterval(id);
  }, [active]);
}

/** The voice line, with a button when the browser needs a tap before it plays the voice. */
function VoiceLine({ voice, className }: { voice: VoiceControls; className: string }) {
  // The browser tells nobody when it blocks or allows the voice, so look again every second while voice is live.
  useSecondTick(voice.status === "live");
  const words = voiceWords(voice.status);
  if (words === null) return null;
  return (
    <div className={`flex min-w-0 flex-wrap items-center gap-2 ${className}`}>
      <p className="min-w-0 text-caption text-fg-muted break-anywhere" role="status">
        {words}
      </p>
      {voice.status === "live" && voice.isBlocked() ? (
        <Button variant="secondary" onClick={voice.resume}>
          Turn on voice
        </Button>
      ) : null}
    </div>
  );
}

/** The bar at the bottom of every Public screen. Pure: it shows what it is given. */
export function PlayerBarView({ view, voice, onToggle, onOpen }: { view: PlayerView; voice: VoiceControls; onToggle: () => void; onOpen: () => void }) {
  const words = statusWords(view.status);
  const pause = showsPause(view.status, view.wantsPlay);
  return (
    <section aria-label="Player" className="min-w-0 border-t border-line bg-canvas px-4 py-2 pb-safe">
      <div className="flex min-w-0 items-center gap-3">
      <Button variant="quiet" onClick={onOpen} className="!justify-start !text-fg min-w-0 flex-1 gap-3 !px-0 text-left" aria-label="Open now playing">
        <Cover url={view.coverUrl} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="min-w-0 text-body font-semibold break-anywhere">{view.available ? view.title : "This station is not on air yet."}</span>
          <span className="min-w-0 text-caption text-fg-muted break-anywhere">{view.available ? `${view.artist === "" ? "" : `${view.artist} · `}${words.mode}` : ""}</span>
        </span>
      </Button>
      <IconButton
        label={pause ? "Pause" : "Play"}
        icon={pause ? "pause" : "play"}
        variant="primary"
        size="primary"
        onClick={onToggle}
        disabled={!view.available}
      />
      </div>
      <VoiceLine voice={voice} className="pt-1" />
    </section>
  );
}

/** The larger view: cover, text, the long status line, times, volume, and the main button. */
export function NowPlayingView({ view, voice, volume, onVolume, onToggle }: { view: PlayerView; voice: VoiceControls; volume: number; onVolume: (percent: number) => void; onToggle: () => void }) {
  const words = statusWords(view.status);
  const pause = showsPause(view.status, view.wantsPlay);
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex min-w-0 items-center gap-4">
        <span className="flex size-24 shrink-0 items-center justify-center overflow-hidden rounded-surface bg-surface-muted" aria-hidden="true">
          {view.coverUrl === null ? null : <img src={view.coverUrl} alt="" className="size-full object-cover" />}
        </span>
        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-title font-semibold break-anywhere">{view.title}</p>
          {view.artist === "" ? null : <p className="text-body break-anywhere">{view.artist}</p>}
          {view.album === "" ? null : <p className="text-caption text-fg-muted break-anywhere">{view.album}</p>}
          <p className="text-caption font-semibold">{words.mode}</p>
        </div>
      </div>
      {words.note === null ? null : <p className="text-body text-fg-muted">{words.note}</p>}
      <VoiceLine voice={voice} className="" />
      {view.progress === null ? null : (
        <p className="flex justify-between text-caption tabular-nums text-fg-muted">
          <span>{formatClock(view.progress.elapsedMs)}</span>
          <span>-{formatClock(view.progress.totalMs - view.progress.elapsedMs)}</span>
        </p>
      )}
      <Button variant="primary" size="primary" onClick={onToggle}>
        {pause ? "Pause" : view.status === "failed" ? "Try again" : "Play"}
      </Button>
      <Slider label="Volume" value={volume} min={0} max={100} step={5} onValueChange={onVolume} valueText={(v) => `${v} percent`} />
    </div>
  );
}

function progressOf(current: TimelineItem | null): PlayerView["progress"] {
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
  useSecondTick(snap.current !== null);
  const { title, artist, album, cover } = textParts(trackInfoFor(snap.current));
  const view: PlayerView = {
    status: snap.status,
    wantsPlay: snap.wantsPlay,
    available,
    title: title ?? stationName,
    artist: artist ?? "",
    album: album ?? "",
    coverUrl: cover,
    progress: progressOf(snap.current),
  };
  // Rebuilt only when the text changes, so the system media controls are not redrawn every second.
  const media = useMemo<MediaInfo | null>(
    () => (title === null ? null : { title, artist: artist ?? "", album: album ?? "", artworkUrl: cover ?? null }),
    [title, artist, album, cover],
  );
  return { view, media };
}

function toggle(status: PlaybackStatus, wantsPlay: boolean): void {
  const session = ensureSession();
  if (session === null) return;
  setMusicAudioSession(navigator);
  if (showsPause(status, wantsPlay)) session.pause();
  else session.play();
}

/** The persistent player for the Public frame: the bar, the Now playing dialog, the idle question, the system media controls. */
export function PlayerBar({ voice = NO_VOICE }: { voice?: VoiceControls }) {
  const { name } = useStation();
  const { view, media: info } = useView(name);
  const snap = usePlayerSnapshot();
  const volume = usePlayerVolume();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const media = attachMediaSession(navigator, (init) => new MediaMetadata(init), {
      play: () => ensureSession()?.play(),
      pause: () => ensureSession()?.pause(),
    });
    media.show(info);
    media.setPlaying(showsPause(view.status, view.wantsPlay));
    return media.detach;
  }, [info, view.status, view.wantsPlay]);

  // The idle clock counts a press or a key as a sign the listener is there.
  useEffect(() => {
    const seen = (): void => currentSession()?.noteActivity();
    window.addEventListener("pointerdown", seen);
    window.addEventListener("keydown", seen);
    return () => {
      window.removeEventListener("pointerdown", seen);
      window.removeEventListener("keydown", seen);
    };
  }, []);

  const onToggle = (): void => {
    // A press is the tap a browser waits for before it plays a voice that arrived by itself.
    voice.resume();
    toggle(view.status, view.wantsPlay);
  };
  return (
    <>
      <PlayerBarView view={view} voice={voice} onToggle={onToggle} onOpen={() => setOpen(true)} />
      <VisuallyHidden>
        <span role="status">{info === null ? "" : `Now playing: ${info.title}${info.artist === "" ? "" : ` by ${info.artist}`}`}</span>
      </VisuallyHidden>
      <Dialog open={open} onOpenChange={setOpen} title="Now playing" closeLabel="Close">
        <NowPlayingView view={view} voice={voice} volume={volume} onVolume={setPlayerVolume} onToggle={onToggle} />
      </Dialog>
      <Dialog open={snap.idlePrompt} onOpenChange={(next) => { if (!next) currentSession()?.pause(); }} title="Are you still listening?" closeLabel="Stop">
        <Button variant="primary" size="primary" onClick={() => currentSession()?.confirmListening()}>
          Keep listening
        </Button>
      </Dialog>
    </>
  );
}
