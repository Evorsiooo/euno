import { computeClockSnapshot, ServerClockTracker, type ClockSyncSnapshot } from "../../../../core";
import { syncServerClock, type ClockReading, type ClockSyncOptions } from "./clockSync";
import type { PlayerSettings } from "./playerSettings";

type ClockSettings = Pick<PlayerSettings, "clockStaleAfterMs" | "clockTrackMaxRttMs" | "clockHistorySize">;

function makeTracker(settings: ClockSettings): ServerClockTracker {
  return new ServerClockTracker({
    staleAfterMs: settings.clockStaleAfterMs,
    maxAcceptableRttMs: settings.clockTrackMaxRttMs,
    maxHistorySize: settings.clockHistorySize,
  });
}

/** The server clock the player goes by: the tracker's pick, or a slow first answer until one is good enough. */
export class PlayerClock {
  private tracker: ServerClockTracker;
  private settings: ClockSettings;
  private held: ClockSyncSnapshot | null = null;
  private woken = false;
  /** The newest sync's number, and that of the one still reading (0 for none). */
  private newest = 0;
  private syncing = 0;

  constructor(settings: ClockSettings) {
    this.settings = settings;
    this.tracker = makeTracker(settings);
  }

  get snapshot(): ClockSyncSnapshot | null {
    return this.held;
  }

  /** The server's time at `monoNowMs`, or `null` before the first reading. */
  now(monoNowMs: number): number | null {
    return this.held === null ? null : monoNowMs + this.held.offsetMs;
  }

  /** Whether the clock is out of date and nothing is reading it. */
  wantsRead(monoNowMs: number): boolean {
    return this.syncing === 0 && this.tracker.isClockStale(monoNowMs);
  }

  /** Reads the server clock. A newer sync wins over an older one. `use` gets each answer that changed something. */
  sync(o: Pick<ClockSyncOptions, "samples" | "maxRttMs" | "read" | "monoNow"> & { readonly open: () => boolean; readonly use: (reading: ClockReading) => void }): Promise<boolean> {
    this.newest += 1;
    const mine = this.newest;
    this.syncing = mine;
    return syncServerClock({
      samples: o.samples,
      maxRttMs: o.maxRttMs,
      monoNow: o.monoNow,
      read: o.read,
      current: () => o.open() && mine === this.newest,
      use: (reading) => {
        if (this.take(reading)) o.use(reading);
      },
      finished: () => {
        if (this.syncing === mine) this.syncing = 0;
      },
    });
  }

  /** After a sleep or an outage: the next reading replaces everything from before, even a slow one. */
  wake(): void {
    this.tracker.markWakeOrNetworkRecovery();
    this.woken = true;
  }

  /** New numbers from the station. The clock in use stays; the new tracker starts collecting. */
  configure(settings: ClockSettings): void {
    const previous = this.settings;
    this.settings = settings;
    const same =
      settings.clockStaleAfterMs === previous.clockStaleAfterMs &&
      settings.clockTrackMaxRttMs === previous.clockTrackMaxRttMs &&
      settings.clockHistorySize === previous.clockHistorySize;
    if (!same) this.tracker = makeTracker(settings);
  }

  /**
   * Takes in one answer. `false` when it changes nothing: too slow while a clock is held (it replaces one only
   * after a wake, and a listener with none can still play by it), or a time no clock can hold.
   */
  private take(reading: ClockReading): boolean {
    const sample = { clientSendMonoMs: reading.sentAtMono, clientReceiveMonoMs: reading.receivedAtMono, serverTimeUtcMs: reading.utc };
    try {
      if (this.tracker.recordSample(sample) !== null) this.held = this.tracker.getSnapshot();
      else if (this.held === null || this.woken) this.held = computeClockSnapshot(sample);
      else return false;
      this.woken = false;
      return true;
    } catch {
      return false;
    }
  }
}
