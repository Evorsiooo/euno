import { deskDelaySeconds, isDeskChange } from "../core/studio/deskDelay";
import type { Coordinator } from "../platform/contracts";
import type { SqlStudioSessionStore, StoredStudioSession } from "../platform/adapters/studio";
import { STUDIO_PROTOCOL_GROUP, type SettingsOf } from "../platform/settings";
import { STUDIO_DEFAULTS_GROUP } from "../platform/settings/studioDefaultsGroup";
import { appendStudioCommand, createStudioCommandLog } from "../core/studio/commandLog";
import { parseStudioCommand } from "../core/studio/protocol";
import { STUDIO_PROTOCOL_VERSION, type ParseStudioCommandResult, type StudioCommand, type StudioCommandLogState } from "../core/studio/protocolTypes";
import type { StudioSubmitInput, StudioSubmitOutcome, StudioSyncOutcome } from "./routes/studio";
import { applyStudioCommand, studioCommandEffectiveAtUtcMs, type StudioDeskFacts, type StudioSnapshot } from "../core/studio/snapshot";

/** The part of the admin settings the studio sessions read. */
export interface StudioSessionSettings {
  get<K extends "studioProtocol" | "studioDefaults">(key: K): Promise<SettingsOf<K>>;
}

export interface StudioSessionServiceOptions {
  readonly store: SqlStudioSessionStore;
  /** Where the lease is read back, to check the sender still holds it. */
  readonly coordinator: Coordinator;
  /** The library, so a command cannot name a track that does not exist. */
  readonly tracks?: { get(id: string): Promise<{ readonly durationMs?: number } | null> };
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

/** The library track a command asks listeners to play, if any. */
function trackIdOf(command: StudioCommand): string | null {
  if (command.type === "deck.load" || command.type === "autodj.queue") return command.payload.trackId;
  return command.type === "soundboard.trigger" ? command.payload.clipTrackId : null;
}

/**
 * What the DJ does at the desk reaches listeners this much later than it was sent, set by the server's clock: by
 * then their players have heard of it, so nothing is cut off the start of a track.
 */
function deskDelayed(command: StudioCommand, delayMs: number): StudioCommand {
  return isDeskChange(command.type) ? { ...command, applyAtUtcMs: command.sentAtUtcMs + delayMs } : command;
}

/**
 * Commands take effect in the order they are numbered: one that asks for a time before the command ahead of it
 * takes effect with that command instead. The time asked for was already limited, so this stays inside the limit.
 */
function inOrder(command: StudioCommand, previousAtUtcMs: number): StudioCommand {
  return studioCommandEffectiveAtUtcMs(command) >= previousAtUtcMs ? command : { ...command, applyAtUtcMs: previousAtUtcMs };
}

/**
 * The public copy of a command, or `null` for one listeners must not see (mic and headphone state). It carries no
 * account id (the host is just "host") and no free text about why a track was skipped.
 */
function publicCommand(command: StudioCommand): StudioCommand | null {
  if (command.type === "mic.mute" || command.type === "deck.pfl") return null;
  const base: StudioCommand = { ...command, actorId: "host" };
  return base.type === "autodj.skip" ? { ...base, payload: {} } : base;
}

function publicSnapshot(snapshot: StudioSnapshot): StudioSnapshot {
  const { A, B } = snapshot.decks;
  return { ...snapshot, micMuted: {}, decks: { A: { ...A, pfl: false }, B: { ...B, pfl: false } } };
}

/** A show whose lease ended is over: apply the same change `broadcast.end` makes, which also stops the decks. */
function endedSnapshot(state: StudioCommandLogState, now: number): StudioSnapshot {
  return applyStudioCommand(state.snapshot, {
    version: STUDIO_PROTOCOL_VERSION,
    channelId: state.channelId,
    sessionId: state.sessionId,
    seq: state.lastSeq,
    sentAtUtcMs: now,
    actorId: "server",
    type: "broadcast.end",
    payload: { reason: "lease_expired" },
  });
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

  /** Whether this channel has ever gone on air, and whether the latest show is still marked live. */
  async broadcast(channelId: string): Promise<"never" | "ended" | "live"> {
    return this.logged("broadcast check", async () => {
      const stored = await this.options.store.load(channelId);
      return stored === null ? "never" : stored.state.snapshot.live ? "live" : "ended";
    });
  }

  /** The channels with a saved session, read at most once per idle poll. */
  private channels: { readonly ids: Set<string>; readonly until: number } | null = null;

  /**
   * The public sync takes any channel id, so a made-up one must not cost a read of its own. The station's channel is
   * always looked up; another one is found within an idle poll of its first show (at once on the server that started it).
   */
  private async mayHaveSession(channelId: string, settings: SettingsOf<"studioProtocol">): Promise<boolean> {
    if (channelId === "default") return true;
    const now = this.nowFn();
    if (this.channels === null || now >= this.channels.until) {
      this.channels = { ids: new Set(await this.options.store.channelIds()), until: now + settings.idlePollSeconds * 1_000 };
    }
    return this.channels.ids.has(channelId);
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
   * What the desk's state needs that the command does not say: how long a silent desk keeps listeners (without
   * dead-air protection, for good), and the length of a track being loaded.
   */
  private async deskFacts(command: StudioCommand): Promise<StudioDeskFacts> {
    const air = (await this.options.settings?.get("studioDefaults")) ?? STUDIO_DEFAULTS_GROUP.defaults;
    const holdMs = air.deadAirEnabled ? air.deadAirSeconds * 1_000 : Number.MAX_SAFE_INTEGER;
    const loadedMs = command.type === "deck.load" ? (await this.options.tracks?.get(command.payload.trackId))?.durationMs : undefined;
    return loadedMs === undefined ? { holdMs } : { holdMs, loadedMs };
  }

  /**
   * Applies one command from `holderId`, who says it holds lease `epoch` of `channelId`. `rawCommand` is what the
   * browser sent: the server replaces its channel, sender, sequence number and time. A `broadcast.start` begins a
   * new session; every other command must name the live session (`sessionId`).
   */
  submit(input: StudioSubmitInput): Promise<StudioSubmitOutcome> {
    return this.logged("command", async () => {
      const outcome = await this.submitOnce(input);
      if (outcome.status === "ok") this.channels?.ids.add(input.channelId);
      return outcome;
    });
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
    const command = await this.acceptable(stampAndParse(input, base, now, settings));
    if (command === null) {
      return { status: "invalid" };
    }
    const appended = appendStudioCommand(base, inOrder(deskDelayed(command, deskDelaySeconds(settings) * 1_000), base.snapshot.asOfUtcMs), { requireContiguous: true, desk: await this.deskFacts(command) });
    if (!appended.ok) {
      // Cannot happen: the sequence number was just made from the log. Treated as a lost race.
      return null;
    }
    const saved = await this.options.store.save(appended.state, epoch, stored?.version ?? null, now);
    if (saved === "conflict") return null;
    return saved === "saved" ? { status: "ok", seq: command.seq, sessionId: base.sessionId, command, before: base.snapshot, after: appended.state.snapshot } : { status: "not_holder" };
  }

  /** The command, if it parsed and any track it names is in the library. */
  private async acceptable(parsed: ParseStudioCommandResult): Promise<StudioCommand | null> {
    if (!parsed.ok) return null;
    const id = trackIdOf(parsed.command);
    const known = id === null || this.options.tracks === undefined || (await this.options.tracks.get(id)) !== null;
    return known ? parsed.command : null;
  }

  /** The current state of the channel's show, the latest commands, and how long to wait before asking again. */
  sync(channelId: string): Promise<StudioSyncOutcome> {
    return this.logged("sync", async () => {
      const settings = await this.settings();
      const stored: StoredStudioSession | null = (await this.mayHaveSession(channelId, settings)) ? await this.options.store.load(channelId) : null;
      if (stored === null) {
        return { status: "none", nextPollSeconds: settings.idlePollSeconds };
      }
      const { state } = stored;
      // Released, expired or taken over, with no `broadcast.end`.
      const ended = state.snapshot.live && (await this.options.coordinator.getLease(channelId))?.epoch !== stored.epoch;
      const live = state.snapshot.live && !ended;
      const recent = live ? state.entries.slice(Math.max(0, state.entries.length - settings.syncMaxCommands)) : [];
      return {
        status: "ok",
        sessionId: state.sessionId,
        live,
        lastSeq: state.lastSeq,
        snapshot: publicSnapshot(ended ? endedSnapshot(state, Math.trunc(this.nowFn())) : state.snapshot),
        commands: recent.map(publicCommand).filter((c) => c !== null),
        nextPollSeconds: live ? settings.livePollSeconds : settings.idlePollSeconds,
      };
    });
  }
}
