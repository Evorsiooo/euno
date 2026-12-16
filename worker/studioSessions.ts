import type { Coordinator } from "../platform/contracts";
import type { SqlStudioSessionStore, StoredStudioSession } from "../platform/adapters/studio";
import { STUDIO_PROTOCOL_GROUP, type SettingsOf } from "../platform/settings";
import { appendStudioCommand, createStudioCommandLog, syncStudioLog } from "../core/studio/commandLog";
import { parseStudioCommand } from "../core/studio/protocol";
import { STUDIO_PROTOCOL_VERSION, type StudioCommand, type StudioCommandLogState } from "../core/studio/protocolTypes";
import type { StudioSubmitInput, StudioSubmitOutcome, StudioSyncOutcome } from "./routes/studio";
import type { StudioSnapshot } from "../core/studio/snapshot";

/** The part of the admin settings the studio sessions read. */
export interface StudioSessionSettings {
  get(key: "studioProtocol"): Promise<SettingsOf<"studioProtocol">>;
}

export interface StudioSessionServiceOptions {
  readonly store: SqlStudioSessionStore;
  /** Where the lease is read back, to check the sender still holds it. */
  readonly coordinator: Coordinator;
  /** Admin settings. Without them the seed defaults apply. */
  readonly settings?: StudioSessionSettings;
  /** Receives detail for server logs. Never shown to visitors. */
  readonly log: (detail: string) => void;
  readonly nowFn?: () => number;
  readonly newId?: () => string;
}

/** What every failing call of the service throws: generic text only. The detail has gone to the log. */
export class StudioUnavailableError extends Error {
  constructor() {
    super("Studio is unavailable right now.");
    this.name = "StudioUnavailableError";
  }
}

/** A new show may start unless one is live under this lease epoch or a newer one. An older epoch's show is replaced. */
function mayStart(stored: StoredStudioSession | null, epoch: number): boolean {
  return stored === null || !stored.state.snapshot.live || stored.epoch < epoch;
}

/**
 * Every other command must name the session that is live now, under the lease epoch that started it. A takeover or an
 * expired lease ends the show (ADR 0004, decision 3): the next holder starts a new one.
 */
function matchesLiveSession(stored: StoredStudioSession | null, sessionId: string | undefined, epoch: number): boolean {
  return stored !== null && stored.state.snapshot.live && stored.epoch === epoch && sessionId === stored.state.sessionId;
}

/** The browser's command with the server's channel, session, number, time and sender, checked by the protocol parser. */
function stampAndParse(input: StudioSubmitInput, base: StudioCommandLogState, now: number, settings: SettingsOf<"studioProtocol">) {
  return parseStudioCommand(
    {
      ...input.rawCommand,
      version: STUDIO_PROTOCOL_VERSION,
      channelId: input.channelId,
      sessionId: base.sessionId,
      seq: base.lastSeq + 1,
      sentAtUtcMs: now,
      actorId: input.holderId,
    },
    { maxIdLength: settings.maxIdLength, maxTextLength: settings.maxTextLength, maxApplyAheadMs: settings.maxApplyAheadMs },
  );
}

/** Public copies carry no account ids: the host is just "host". */
function publicCommand(command: StudioCommand): StudioCommand {
  const base: StudioCommand = { ...command, actorId: "host" };
  return base.type === "mic.mute" ? { ...base, payload: { ...base.payload, hostId: "host" } } : base;
}

function publicSnapshot(snapshot: StudioSnapshot): StudioSnapshot {
  return { ...snapshot, micMuted: {} };
}

/**
 * Runs the studio command log of each channel on top of the store: it checks that the sender
 * holds the lease (holder and epoch), gives each accepted command its sequence number and time
 * from the server, applies it, and saves with a compare-and-set that also fences by epoch.
 * Late joiners read the log back (`sync`). Failures are logged with their detail and rethrown as
 * the generic error.
 */
export class StudioSessionService {
  private readonly nowFn: () => number;
  private readonly newId: () => string;

  constructor(private readonly options: StudioSessionServiceOptions) {
    this.nowFn = options.nowFn ?? Date.now;
    this.newId = options.newId ?? (() => crypto.randomUUID());
  }

  private async logged<T>(what: string, work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (err) {
      this.options.log(`${what} failed: ${err instanceof Error ? `${err.name}: ${err.message}` : "unexpected error"}`);
      throw new StudioUnavailableError();
    }
  }

  private settings(): Promise<SettingsOf<"studioProtocol">> {
    return this.options.settings?.get("studioProtocol") ?? Promise.resolve(STUDIO_PROTOCOL_GROUP.defaults);
  }

  /**
   * Applies one command from `holderId`, who says it holds lease `epoch` of `channelId`. `rawCommand` is what the
   * browser sent: the server replaces its channel, sender, sequence number and time. A `broadcast.start` begins a
   * new session; every other command must name the live session (`sessionId`).
   */
  submit(input: StudioSubmitInput): Promise<StudioSubmitOutcome> {
    return this.logged("command", () => this.submitOnce(input));
  }

  /** Tries the command until it is saved, refused, or the admin's number of tries is used up. */
  private async submitOnce(input: StudioSubmitInput): Promise<StudioSubmitOutcome> {
    const settings = await this.settings();
    for (let attempt = 0; attempt < settings.commandSaveAttempts; attempt += 1) {
      const outcome = await this.tryOnce(input, settings);
      if (outcome !== null) return outcome;
    }
    return { status: "busy" };
  }

  private async holdsLease({ channelId, holderId, epoch }: StudioSubmitInput): Promise<boolean> {
    const lease = await this.options.coordinator.getLease(channelId);
    return lease !== null && lease.holderId === holderId && lease.epoch === epoch;
  }

  /** One read, check, apply and save. `null`: another request saved first, so try again. */
  private async tryOnce(input: StudioSubmitInput, settings: SettingsOf<"studioProtocol">): Promise<StudioSubmitOutcome | null> {
    const { channelId, epoch } = input;
    if (!(await this.holdsLease(input))) {
      return { status: "not_holder" };
    }
    const stored = await this.options.store.load(channelId);
    const isStart = input.rawCommand["type"] === "broadcast.start";
    if (!(isStart ? mayStart(stored, epoch) : matchesLiveSession(stored, input.sessionId, epoch))) {
      return { status: "state" };
    }
    const now = Math.trunc(this.nowFn());
    const base: StudioCommandLogState =
      isStart || stored === null
        ? createStudioCommandLog(channelId, this.newId(), settings.logMaxEntries)
        : { ...stored.state, maxEntries: settings.logMaxEntries };
    const parsed = stampAndParse(input, base, now, settings);
    if (!parsed.ok) {
      return { status: "invalid" };
    }
    const appended = appendStudioCommand(base, parsed.command, { requireContiguous: true });
    if (!appended.ok) {
      // Cannot happen: the sequence number was just made from the log. Treated as a lost race.
      return null;
    }
    const saved = await this.options.store.save(appended.state, epoch, stored?.version ?? null, now);
    if (saved === "conflict") return null;
    return saved === "saved" ? { status: "ok", seq: parsed.command.seq, sessionId: base.sessionId } : { status: "not_holder" };
  }

  /** What a browser that has applied commands up to `sinceSeq` of session `sessionId` needs next. */
  sync(channelId: string, sinceSeq: number, sessionId: string | undefined): Promise<StudioSyncOutcome> {
    return this.logged("sync", async () => {
      const stored: StoredStudioSession | null = await this.options.store.load(channelId);
      if (stored === null) {
        return { status: "none" };
      }
      const { state } = stored;
      // A show whose lease ended (released, expired or taken over) is over, even with no `broadcast.end`.
      const ended = state.snapshot.live && (await this.options.coordinator.getLease(channelId))?.epoch !== stored.epoch;
      // A browser on an older session starts again from the snapshot, and so does one whose show just ended.
      const synced = syncStudioLog(state, !ended && (sessionId === undefined || sessionId === state.sessionId) ? sinceSeq : -1);
      return {
        status: "ok",
        sessionId: state.sessionId,
        live: state.snapshot.live && !ended,
        lastSeq: state.lastSeq,
        sync:
          synced.kind === "deltas"
            ? { kind: "deltas", entries: synced.entries.map(publicCommand) }
            : { kind: "snapshot", snapshot: publicSnapshot(ended ? { ...synced.snapshot, live: false } : synced.snapshot) },
      };
    });
  }
}
