import type { VoiceApi, VoiceState } from "./voiceApi";
import type { VoiceJoin } from "../../../entities/voice/join";
import type { Publisher, PublisherLoader } from "../../../entities/voice/publish/types";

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

type Answer = NonNullable<Awaited<ReturnType<VoiceApi["join"]>>>;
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
 *
 * One step runs at a time. Every join counts minutes on the provider, so a room that could not be reached, or that
 * dropped, is tried again with the join already held until that join is about to run out.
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
  /** The run whose step is running now, so two never overlap. */
  let busyRun: number | null = null;
  /** The room in use dropped while a step was running. */
  let dropped = false;
  /** A join whose room is still to be reached. */
  let pending: Answer | null = null;
  /** The next provider has been asked for once since the last renewal or switch. */
  let prepareTried = false;
  /** The room a move away from has already been asked for, so a move that cannot be made is not asked for over and over. */
  let movedFrom: string | null = null;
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
  /** `behind`: listeners may be where the DJ is not, even though the old room still works. */
  const failed = (mine: number, behind = false) => {
    failures += 1;
    if (behind || !rooms.has(activeId ?? "")) set({ status: activeId === null ? "unavailable" : "reconnecting" });
    const { retryBaseMs, retryMaxMs } = settings();
    schedule(mine, Math.min(retryMaxMs, retryBaseMs * 2 ** Math.min(failures - 1, 20)));
  };
  /** The provider ended a connection. */
  const lost = (mine: number, key: string, room: Room) => {
    if (run !== mine || rooms.get(key) !== room) return;
    close(key);
    if (key !== activeId) return;
    pending = { join: room.join, backup: null };
    if (busyRun !== mine) return failed(mine);
    dropped = true;
    set({ status: "reconnecting" });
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
      await publisher.connect(join, track, () => lost(mine, key, room));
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
    close(key);
    rooms.set(key, room);
    return true;
  };

  const stale = (join: VoiceJoin) => now() >= join.expiresAtUtcMs - settings().renewBeforeExpiryMs;

  /** A failed pre-connection is not tried again until the next renewal; it never costs the DJ the room they are on. */
  const standBy = async (mine: number, backup: VoiceJoin | null): Promise<void> => {
    if (backup === null) return;
    prepareTried = true;
    await enter(mine, backup);
  };

  /** The join already held for a room still to be reached, or a new one. */
  const nextJoin = async (): Promise<Answer | null> => (pending !== null && !stale(pending.join) ? pending : api.join(settings().retryMaxMs));

  const rejoin = async (mine: number): Promise<void> => {
    const answer = await nextJoin();
    if (run !== mine) return;
    pending = answer;
    if (answer === null) return failed(mine);
    if (!(await enter(mine, answer.join))) {
      if (run === mine) failed(mine, true);
      return;
    }
    if (run !== mine) return;
    pending = null;
    activeId = keyOf(answer.join);
    await standBy(mine, answer.backup);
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

  /** Whether what the server says calls for a new join now. Each reason is asked for once. */
  const needsJoin = (found: VoiceState, active: Room): boolean => {
    if (found.activeProviderId !== active.join.providerId) {
      prepareTried = false;
      return true;
    }
    // The switch point is reached: joining again moves the show now, with the DJ there first.
    if (found.plan === "switch" && movedFrom !== activeId) return true;
    if (found.plan !== "prepare" || prepareTried || [...rooms.values()].some((room) => room !== active && room.dropAtMs === null)) return false;
    prepareTried = true;
    return true;
  };

  /** Between renewals: what the server says about the show, and whether that calls for another room. */
  const check = async (mine: number, active: Room | undefined): Promise<void> => {
    const { recheckMs } = settings();
    const found = await api.state(recheckMs);
    if (run !== mine) return;
    if (found !== null) {
      set({ listenersPaused: found.listenersPaused });
      // The show has moved on from the room still to be reached.
      if (pending !== null && found.activeProviderId !== pending.join.providerId) pending = null;
    }
    if (active === undefined) return rejoin(mine);
    if (found !== null && needsJoin(found, active)) {
      const from = activeId;
      await rejoin(mine);
      // Only a join that worked counts as asked: after a failed one the move is asked for again.
      if (found.plan === "switch" && failures === 0) movedFrom = from;
      return;
    }
    if (found !== null) {
      failures = 0;
      set({ status: "live" });
    }
    schedule(mine, recheckMs);
  };

  const advance = async (mine: number): Promise<void> => {
    for (const [key, room] of rooms) if (room.dropAtMs !== null && now() >= room.dropAtMs) close(key);
    const active = rooms.get(activeId ?? "");
    if (active !== undefined && stale(active.join)) {
      prepareTried = false;
      return rejoin(mine);
    }
    if (active === undefined && pending === null) return rejoin(mine);
    return check(mine, active);
  };

  const step = async (mine: number): Promise<void> => {
    if (run !== mine || busyRun === mine) return;
    busyRun = mine;
    try {
      await advance(mine);
    } finally {
      if (busyRun === mine) busyRun = null;
    }
    if (run === mine && dropped) {
      dropped = false;
      failed(mine);
    }
  };

  const stop = () => {
    run += 1;
    stopTimer?.();
    stopTimer = null;
    for (const key of [...rooms.keys()]) close(key);
    mic = null;
    activeId = null;
    failures = 0;
    pending = null;
    prepareTried = false;
    movedFrom = null;
    dropped = false;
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
    /** Starts the other DJs' voices if the browser blocked them; call from a press. */
    resumeAudio(): void {
      for (const room of rooms.values()) void room.publisher.resumeAudio?.().catch(() => undefined);
    },
    stop,
  };
}
