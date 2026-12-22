import type { VoiceApi, VoiceState } from "./voiceApi";
import type { VoiceJoin } from "../../../entities/voice/join";
import type { Publisher, PublisherLoader } from "./publish/types";

/** `unavailable`: the server gave no join and none was ever made (voice may not be set up). The music is never affected. */
export type DjVoiceStatus = "off" | "connecting" | "live" | "reconnecting" | "unavailable";
export type DjVoice = { readonly status: DjVoiceStatus; readonly listenersPaused: boolean };

/** The timings used: the admin's voice client settings, the same group listeners read. */
export type VoiceTimings = {
  readonly renewBeforeExpiryMs: number;
  readonly retryBaseMs: number;
  readonly retryMaxMs: number;
  readonly recheckMs: number;
};

export type DjVoiceDeps = {
  readonly api: VoiceApi;
  readonly loadPublisher: PublisherLoader;
  readonly settings: () => VoiceTimings;
  readonly now?: () => number;
  readonly setTimer?: (work: () => void, ms: number) => () => void;
};

type Room = { join: VoiceJoin; publisher: Publisher; track: MediaStreamTrack; dropAtMs: number | null };

const defaultTimer = (work: () => void, ms: number) => {
  const id = setTimeout(work, ms);
  return () => clearTimeout(id);
};

/**
 * The DJ's side of the live voice. It joins the show's room, sends the microphone, joins again before the join runs out,
 * and between those asks which provider the show is on. When a switch is planned it also sends to the next provider, and
 * after a switch it keeps sending to the old one for as long as a listener's join there can still be running, so no
 * listener hears a gap. Each room gets its own copy of the microphone track, so leaving one does not silence another.
 */
export function createDjVoice(deps: DjVoiceDeps) {
  const { api, loadPublisher, settings, now = Date.now, setTimer = defaultTimer } = deps;
  let state: DjVoice = { status: "off", listenersPaused: false };
  let mic: MediaStreamTrack | null = null;
  const rooms = new Map<string, Room>();
  let activeId: string | null = null;
  let failures = 0;
  let stopTimer: (() => void) | null = null;
  /** Grows on every start and stop, so a late answer from an earlier run is dropped. */
  let run = 0;
  const listeners = new Set<() => void>();

  const set = (change: Partial<DjVoice>) => {
    state = { ...state, ...change };
    listeners.forEach((listener) => listener());
  };
  const close = (key: string) => {
    const room = rooms.get(key);
    if (room === undefined) return;
    rooms.delete(key);
    room.track.stop();
    void room.publisher.disconnect().catch(() => undefined);
  };
  const keyOf = (join: VoiceJoin) => `${join.providerId} ${join.roomRef}`;

  const schedule = (mine: number, ms: number) => {
    stopTimer?.();
    stopTimer = setTimer(() => void step(mine), ms);
  };
  const failed = (mine: number) => {
    failures += 1;
    if (!rooms.has(activeId ?? "")) set({ status: activeId === null ? "unavailable" : "reconnecting" });
    const { retryBaseMs, retryMaxMs } = settings();
    schedule(mine, Math.min(retryMaxMs, retryBaseMs * 2 ** Math.min(failures - 1, 20)));
  };

  /** Makes sure the microphone is going to this join's room. False when it could not. */
  const enter = async (mine: number, join: VoiceJoin): Promise<boolean> => {
    const key = keyOf(join);
    const held = rooms.get(key);
    if (held !== undefined) {
      held.join = join;
      held.dropAtMs = null;
      return true;
    }
    const publisher = await loadPublisher(join.clientKind).catch(() => null);
    if (run !== mine || mic === null || publisher === null) return false;
    const track = mic.clone();
    const room: Room = { join, publisher, track, dropAtMs: null };
    try {
      await publisher.connect(join, track, () => {
        if (run !== mine || rooms.get(key) !== room) return;
        close(key);
        if (key === activeId) failed(mine);
      });
    } catch {
      track.stop();
      await publisher.disconnect().catch(() => undefined);
      return false;
    }
    if (run !== mine) {
      track.stop();
      await publisher.disconnect().catch(() => undefined);
      return false;
    }
    track.enabled = mic.enabled;
    rooms.set(key, room);
    return true;
  };

  const rejoin = async (mine: number): Promise<void> => {
    const answer = await api.join(settings().retryMaxMs);
    if (run !== mine) return;
    if (answer === null || !(await enter(mine, answer.join))) {
      if (run === mine) failed(mine);
      return;
    }
    activeId = keyOf(answer.join);
    // A failed pre-connection is tried again at the next join; it never costs the DJ the room they are on.
    if (answer.backup !== null) await enter(mine, answer.backup);
    if (run !== mine) return;
    const keep = new Set([activeId, ...(answer.backup === null ? [] : [keyOf(answer.backup)])]);
    for (const [key, room] of rooms) {
      // A listener may have joined there just now: keep sending for as long as that join lasts.
      if (!keep.has(key)) room.dropAtMs ??= answer.join.expiresAtUtcMs;
    }
    failures = 0;
    set({ status: "live" });
    schedule(mine, settings().recheckMs);
  };

  const moved = (found: VoiceState, room: Room): boolean =>
    found.activeProviderId !== room.join.providerId || (found.plan === "prepare" && ![...rooms.values()].some((r) => r !== room && r.dropAtMs === null));

  const step = async (mine: number): Promise<void> => {
    if (run !== mine) return;
    for (const [key, room] of rooms) if (room.dropAtMs !== null && now() >= room.dropAtMs) close(key);
    const active = rooms.get(activeId ?? "");
    const { renewBeforeExpiryMs, recheckMs } = settings();
    if (active === undefined || now() >= active.join.expiresAtUtcMs - renewBeforeExpiryMs) return rejoin(mine);
    const found = await api.state(recheckMs);
    if (run !== mine) return;
    if (found !== null) set({ listenersPaused: found.listenersPaused });
    if (found !== null && moved(found, active)) return rejoin(mine);
    schedule(mine, recheckMs);
  };

  const stop = () => {
    run += 1;
    stopTimer?.();
    stopTimer = null;
    for (const key of [...rooms.keys()]) close(key);
    mic = null;
    activeId = null;
    failures = 0;
    set({ status: "off", listenersPaused: false });
  };

  return {
    state: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    start(track: MediaStreamTrack): void {
      stop();
      mic = track;
      set({ status: "connecting" });
      void step(run);
    },
    /** Mutes or unmutes what every room is being sent. */
    setMuted(muted: boolean): void {
      for (const track of [mic, ...[...rooms.values()].map((room) => room.track)]) if (track !== null) track.enabled = !muted;
    },
    stop,
  };
}
