import type { Coordinator } from "../platform/contracts";
import type { SqlStudioSessionStore, StoredStudioSession } from "../platform/adapters/studio";
import { STUDIO_PROTOCOL_GROUP, type SettingsOf } from "../platform/settings";
import { appendStudioCommand, createStudioCommandLog, syncStudioLog } from "../core/studio/commandLog";
import { parseStudioCommand } from "../core/studio/protocol";
import { STUDIO_PROTOCOL_VERSION, type StudioCommand, type StudioCommandLogState } from "../core/studio/protocolTypes";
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

/** Why a command was not applied. The route turns each into one generic answer. */
export type StudioSubmitOutcome =
  | { readonly status: "ok"; readonly seq: number; readonly sessionId: string }
  /** The command is malformed or breaks a limit. */
  | { readonly status: "invalid" }
  /** The sender does not hold the lease now, or holds an older epoch. */
  | { readonly status: "not_holder" }
  /** There is no live session, the session id is not the current one, or a broadcast is already live. */
  | { readonly status: "state" }
  /** Other requests kept changing the session. */
  | { readonly status: "busy" };

/** The studio state a listener or DJ browser gets: no account ids. */
export type StudioSyncOutcome =
  | { readonly status: "none" }
  | {
      readonly status: "ok";
      readonly sessionId: string;
      readonly live: boolean;
      readonly lastSeq: number;
      readonly sync:
        | { readonly kind: "deltas"; readonly entries: readonly StudioCommand[] }
        | { readonly kind: "snapshot"; readonly snapshot: StudioSnapshot };
    };

/** What every failing call of the service throws: generic text only. The detail has gone to the log. */
export class StudioUnavailableError extends Error {
  constructor() {
    super("Studio is unavailable right now.");
    this.name = "StudioUnavailableError";
  }
}

/** Public copies carry no account ids: the host is just "host". */
function publicCommand(command: StudioCommand): StudioCommand {
  const base = { ...command, actorId: "host" } as StudioCommand;
  return base.type === "mic.mute" ? ({ ...base, payload: { ...base.payload, hostId: "host" } } as StudioCommand) : base;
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
  submit(input: {
    readonly channelId: string;
    readonly holderId: string;
    readonly epoch: number;
    readonly sessionId: string | undefined;
    readonly rawCommand: Readonly<Record<string, unknown>>;
  }): Promise<StudioSubmitOutcome> {
    return this.logged("command", () => this.submitOnce(input));
  }

  private async submitOnce(input: {
    readonly channelId: string;
    readonly holderId: string;
    readonly epoch: number;
    readonly sessionId: string | undefined;
    readonly rawCommand: Readonly<Record<string, unknown>>;
  }): Promise<StudioSubmitOutcome> {
    const { channelId, holderId, epoch } = input;
    const settings = await this.settings();
    const limits = { maxIdLength: settings.maxIdLength, maxTextLength: settings.maxTextLength, maxApplyAheadMs: settings.maxApplyAheadMs };
    const isStart = input.rawCommand["type"] === "broadcast.start";
    for (let attempt = 0; attempt < settings.commandSaveAttempts; attempt += 1) {
      const lease = await this.options.coordinator.getLease(channelId);
      if (lease === null || lease.holderId !== holderId || lease.epoch !== epoch) {
        return { status: "not_holder" };
      }
      const stored = await this.options.store.load(channelId);
      if (!isStart && (stored === null || !stored.state.snapshot.live || input.sessionId !== stored.state.sessionId)) {
        return { status: "state" };
      }
      if (isStart && stored?.state.snapshot.live === true && stored.epoch >= epoch) {
        // Live under this holder (or a newer one already): a second start is a mistake. An older epoch's show is replaced.
        return { status: "state" };
      }
      const now = Math.trunc(this.nowFn());
      const base: StudioCommandLogState =
        isStart || stored === null
          ? createStudioCommandLog(channelId, this.newId(), settings.logMaxEntries)
          : { ...stored.state, maxEntries: settings.logMaxEntries };
      const parsed = parseStudioCommand(
        {
          ...input.rawCommand,
          version: STUDIO_PROTOCOL_VERSION,
          channelId,
          sessionId: base.sessionId,
          seq: base.lastSeq + 1,
          sentAtUtcMs: now,
          actorId: holderId,
        },
        limits,
      );
      if (!parsed.ok) {
        return { status: "invalid" };
      }
      const appended = appendStudioCommand(base, parsed.command, { requireContiguous: true });
      if (!appended.ok) {
        // Cannot happen: the sequence number was just made from the log. Treated as a lost race.
        continue;
      }
      const saved = await this.options.store.save(appended.state, epoch, stored?.version ?? null, now);
      if (saved === "saved") {
        return { status: "ok", seq: parsed.command.seq, sessionId: base.sessionId };
      }
      if (saved === "fenced") {
        return { status: "not_holder" };
      }
    }
    return { status: "busy" };
  }

  /** What a browser that has applied commands up to `sinceSeq` of session `sessionId` needs next. */
  sync(channelId: string, sinceSeq: number, sessionId: string | undefined): Promise<StudioSyncOutcome> {
    return this.logged("sync", async () => {
      const stored: StoredStudioSession | null = await this.options.store.load(channelId);
      if (stored === null) {
        return { status: "none" };
      }
      const { state } = stored;
      // A browser on an older session starts again from the snapshot.
      const synced = syncStudioLog(state, sessionId === undefined || sessionId === state.sessionId ? sinceSeq : -1);
      return {
        status: "ok",
        sessionId: state.sessionId,
        live: state.snapshot.live,
        lastSeq: state.lastSeq,
        sync:
          synced.kind === "deltas"
            ? { kind: "deltas", entries: synced.entries.map(publicCommand) }
            : { kind: "snapshot", snapshot: publicSnapshot(synced.snapshot) },
      };
    });
  }
}
