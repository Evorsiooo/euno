import { useSyncExternalStore } from "react";
import { browserEngine } from "./engine";
import { levelFrom } from "./level";
import { followPlayerOutput } from "./outputs";
import { watchHealth } from "./health";
import { setPlayerLook } from "./look";
import { PlaybackSession, type PlayerSnapshot, type PlayerSources } from "./playbackSession";
import { PLAYER_FALLBACK, type PlayerSettings } from "./playerSettings";
import { keepQuality, QualityControl, storedQuality, type QualityChoice } from "./quality";
import { keepOneTabPlaying, tabLockName, type OwnedPlayer } from "./tabs";
import type { ChannelLike, TimelineItem } from "../../../../core";

/** What the screens show about a track. The text comes from the station's now-playing read, which another part fills in. */
export type TrackInfo = {
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  readonly coverUrl: string | null;
  /** Set for a track on the DJ's decks, where the schedule does not name it. */
  readonly trackId?: string | null;
};

type Config = {
  channelId: string;
  sources: PlayerSources | null;
  trackInfo: (item: TimelineItem) => TrackInfo | null;
  settings: PlayerSettings;
};

const config: Config = { channelId: "default", sources: null, trackInfo: () => null, settings: PLAYER_FALLBACK };

/**
 * Tells the player where its reads come from. Called once by the page that owns the addresses (the public
 * now-playing and schedule route). Until then the player has no source and shows the "not on air yet" state.
 */
export function configurePlayer(next: { channelId?: string; sources?: PlayerSources; trackInfo?: Config["trackInfo"]; settings?: PlayerSettings }): void {
  if (next.channelId !== undefined) config.channelId = next.channelId;
  if (next.sources !== undefined) {
    config.sources = next.sources;
    onAir = true;
    checking = false;
  }
  if (next.trackInfo !== undefined) config.trackInfo = next.trackInfo;
  if (next.settings !== undefined) {
    config.settings = next.settings;
    session?.applySettings(next.settings);
    quality?.configure(next.settings.tiers);
  }
  emit();
}

let session: PlaybackSession | null = null;
let leaveTabs: () => void = () => undefined;
let leaveOutput: () => void = () => undefined;
/** The session's audio context, started by the press that made it. */
let audio: AudioContext | null = null;
let quality: QualityControl | null = null;

let stopHealth: () => void = () => undefined;
let choice: QualityChoice | null = null;
const choiceListeners = new Set<() => void>();
const kept = (): Storage | undefined => (typeof localStorage === "undefined" ? undefined : localStorage);
const currentChoice = (): QualityChoice => (choice ??= storedQuality(kept()));

/** The listener's audio quality: Auto follows the device, Full and Lite hold it. */
export function setPlayerQuality(next: QualityChoice): void {
  choice = next;
  keepQuality(kept(), next);
  quality?.choose(next);
  for (const listener of [...choiceListeners]) listener();
}

export function usePlayerQuality(): QualityChoice {
  return useSyncExternalStore(
    (listener) => {
      choiceListeners.add(listener);
      return () => choiceListeners.delete(listener);
    },
    currentChoice,
    () => "auto",
  );
}

/** Watches how the device keeps up while it plays, and lightens the mix when it does not. */
function watchQuality(created: PlaybackSession): void {
  const control = new QualityControl({
    choice: currentChoice(),
    config: config.settings.tiers,
    monoNow: () => performance.now(),
    fading: () => created.machineState().transport.kind === "fading",
    apply: (tier) => created.setTier(tier),
    look: setPlayerLook,
  });
  quality = control;
  // Each time the sound breaks off counts once.
  let broken = 0;
  let before = created.getSnapshot().status;
  created.subscribe(() => {
    const status = created.getSnapshot().status;
    if (before === "playing" && (status === "recovering" || status === "buffering")) broken += 1;
    before = status;
  });
  stopHealth = watchHealth(
    {
      setTimeout: (run, ms) => window.setTimeout(run, ms),
      clearTimeout: (id) => window.clearTimeout(id),
      requestFrame: (run) => window.requestAnimationFrame(run),
      monoNow: () => performance.now(),
      hidden: () => document.visibilityState === "hidden",
    },
    () => config.settings.healthSampleMs,
    () => {
      const count = broken;
      broken = 0;
      return count;
    },
    (sample) => {
      // A silent player says nothing about the device.
      if (created.getSnapshot().wantsPlay) control.sample(sample);
    },
  );
}
const listeners = new Set<() => void>();
const IDLE: PlayerSnapshot = { status: "idle", wantsPlay: false, current: null, next: null, idlePrompt: false };

function emit(): void {
  for (const listener of [...listeners]) listener();
}

/** The channel the player plays. */
export function playerChannelId(): string {
  return config.channelId;
}

/** `false` after the schedule answered that there is nothing to play. Until it answers, the station is taken to be on air. */
let onAir = true;
/** True until the first look for something to play has ended. */
let checking = false;

/** `from` is the source that gave the answer: a late answer from a source that has since been replaced is ignored. */
export function setPlayerOnAir(next: boolean, from: PlayerSources): void {
  if (from !== config.sources || (onAir === next && !checking)) return;
  onAir = next;
  checking = false;
  emit();
}

/** A first look for something to play has begun: Play waits for it. */
export function startPlayerCheck(): void {
  checking = true;
  emit();
}

/** The first look is over without an answer: Play stays usable and the player retries on its own. */
export function endPlayerCheck(from: PlayerSources): void {
  if (from !== config.sources || !checking) return;
  checking = false;
  emit();
}

export function usePlayerChecking(): boolean {
  return useSyncExternalStore(subscribe, () => checking, () => false);
}

/** Whether the player can start: it has a source for the schedule, and the schedule is not empty. */
export function playerConfigured(): boolean {
  return config.sources !== null && onAir;
}

/** `playerConfigured` for a screen: it redraws when the page gives the player its source. */
export function usePlayerAvailable(): boolean {
  return useSyncExternalStore(subscribe, playerConfigured, () => false);
}

/** Looks up the text for a track, or `null` when the station has not given any. */
export function trackInfoFor(item: TimelineItem | null): TrackInfo | null {
  return item === null ? null : config.trackInfo(item);
}

let deskTrack: TrackInfo | null = null;
const deskListeners = new Set<() => void>();

/** What the DJ's decks are playing, shown in place of the schedule's track. `null` when the decks are not heard. */
export function setDeskTrack(next: TrackInfo | null): void {
  deskTrack = next;
  for (const listener of [...deskListeners]) listener();
}

export function useDeskTrack(): TrackInfo | null {
  return useSyncExternalStore(
    (listener) => {
      deskListeners.add(listener);
      return () => deskListeners.delete(listener);
    },
    () => deskTrack,
    () => null,
  );
}

let preview: TrackInfo | null = null;
const previewListeners = new Set<() => void>();
// What the page on screen last read about the station, which is newer than the schedule when a DJ changed something.
let pageSays: TrackInfo | null = null;

const tellPreview = (): void => {
  for (const listener of [...previewListeners]) listener();
};

/** What is on air before anyone pressed Play, from the schedule read the player made anyway. `null` when unknown. */
export function setPlayerPreview(next: TrackInfo | null): void {
  preview = next;
  tellPreview();
}

/** A page that reads what is on air hands it over, so the bar and the page agree; `null` when it leaves or does not know. */
export function setPagePreview(next: TrackInfo | null): void {
  pageSays = next;
  tellPreview();
}

/** The page's answer over the schedule's, but the schedule's where both name the same track, as it has the album too. */
function previewNow(): TrackInfo | null {
  if (pageSays === null) return preview;
  return preview?.title === pageSays.title && preview.artist === pageSays.artist ? preview : pageSays;
}

export function usePlayerPreview(): TrackInfo | null {
  return useSyncExternalStore(
    (listener) => {
      previewListeners.add(listener);
      return () => previewListeners.delete(listener);
    },
    previewNow,
    () => null,
  );
}

export const playerLevel = (): number | null => levelFrom(session?.sound.meter ?? null);

/** Creates the session on the first press: the audio context needs a press to start, so nothing is made earlier. */
export function ensureSession(): PlaybackSession | null {
  console.log("probe ensureSession", session !== null, config.sources !== null, performance.now().toFixed(0));
  if (session !== null) return session;
  const sources = config.sources;
  if (sources === null || typeof AudioContext === "undefined") return null;
  session = new PlaybackSession({
    channelId: config.channelId,
    settings: config.settings,
    engineProfile: browserEngine(navigator.userAgent, navigator.maxTouchPoints),
    sources,
    page: {
      onWake: (run) => {
        const onVisible = (): void => {
          if (document.visibilityState === "visible") run();
        };
        window.addEventListener("online", run);
        document.addEventListener("visibilitychange", onVisible);
        return () => {
          window.removeEventListener("online", run);
          document.removeEventListener("visibilitychange", onVisible);
        };
      },
    },
    elements: { A: new Audio(), B: new Audio() },
    context: (audio = new AudioContext()),
    timers: {
      setTimeout: (run, ms) => window.setTimeout(run, ms),
      clearTimeout: (id) => window.clearTimeout(id),
      setInterval: (run, ms) => window.setInterval(run, ms),
      clearInterval: (id) => window.clearInterval(id),
    },
    monoNow: () => performance.now(),
    random: () => Math.random(),
    canPreservePitch: "preservesPitch" in HTMLMediaElement.prototype,
  });
  session.subscribe(emit);
  applyKeptVolume(session);
  watchQuality(session);
  leaveTabs = shareTabs(session);
  leaveOutput = followPlayerOutput(audio, session);
  return session;
}

/**
 * One playing tab for anything that sounds on this station (the live player, or a replay): the last to press Play has
 * it, and the others fade out and pause. Returns the way to stop.
 */
export function shareTabs(player: OwnedPlayer): () => void {
  const channelName = tabLockName(config.channelId);
  return keepOneTabPlaying(player, {
    // Only has to differ from the other players, in this tab and the others.
    tabId: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`,
    channelId: config.channelId,
    locks: "locks" in navigator ? navigator.locks : undefined,
    channel: typeof BroadcastChannel === "undefined" ? undefined : (new BroadcastChannel(channelName) as unknown as ChannelLike),
    handoffFadeMs: config.settings.handoffFadeMs,
    timers: { setInterval: (run, ms) => window.setInterval(run, ms), clearInterval: (id) => window.clearInterval(id) },
    monoNow: () => performance.now(),
    ...("locks" in navigator ? { heldElsewhere: async () => (await navigator.locks.query()).held?.some((lock) => lock.name === channelName) === true } : {}),
  });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The player's state for the screens. Before the first press it is the idle state. */
export function usePlayerSnapshot(): PlayerSnapshot {
  return useSyncExternalStore(subscribe, () => session?.getSnapshot() ?? IDLE, () => IDLE);
}

/** The session, if it exists (after the first press). */
export function currentSession(): PlaybackSession | null {
  return session;
}

export function resetPlayerForTests(): void {
  leaveTabs();
  leaveTabs = () => undefined;
  leaveOutput();
  stopHealth();
  stopHealth = () => undefined;
  quality = null;
  choice = null;
  setPlayerLook("full");
  session?.close();
  session = null;
  config.sources = null;
  onAir = true;
  checking = false;
  preview = null;
  pageSays = null;
  config.trackInfo = () => null;
  config.settings = PLAYER_FALLBACK;
  emit();
}

let volumePercent = 100;
let heardPercent = 100;
const volumeListeners = new Set<() => void>();

/** The listener's volume in percent. It is kept for the whole visit, so it survives a screen change. */
export function setPlayerVolume(percent: number): void {
  volumePercent = Math.min(100, Math.max(0, Math.round(percent)));
  if (volumePercent > 0) heardPercent = volumePercent;
  session?.setVolume(volumePercent / 100);
  for (const listener of [...volumeListeners]) listener();
}

/** Silences the player, or brings back the volume it had. */
export function toggleMute(): void {
  setPlayerVolume(volumePercent === 0 ? heardPercent : 0);
}

export function usePlayerVolume(): number {
  return useSyncExternalStore(
    (listener) => {
      volumeListeners.add(listener);
      return () => volumeListeners.delete(listener);
    },
    () => volumePercent,
    () => 100,
  );
}

let duckGain = 1;

/** How much of the music is heard under a live voice; 1 is all of it. */
export function setPlayerDuck(gain: number): void {
  duckGain = gain;
  session?.setDuck(gain);
}

/** What the live voice needs of the player to lower the music under it. */
export const playerDuck = { onGain: setPlayerDuck, context: (): AudioContext | null => audio };

/** Applies the kept volume to a new session. */
export function applyKeptVolume(created: PlaybackSession): void {
  created.setVolume(volumePercent / 100);
  created.setDuck(duckGain);
}
