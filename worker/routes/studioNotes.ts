import { isDeskChange } from "../../core/studio/deskDelay";
import type { StudioCommand } from "../../core/studio/protocolTypes";
import { studioCommandEffectiveAtUtcMs, type StudioSnapshot } from "../../core/studio/snapshot";
import type { NowPlayingSnapshot } from "../../platform/contracts";
import type { LibraryRuntime } from "./library";
import type { ReplayRuntime } from "./replays";
import type { StudioSessionRouteServices, StudioSubmitOutcome } from "./studio";

/** One desk command: the desk before and after it. A snapshot's `asOfUtcMs` is when listeners hear it. */
export interface DeskChange {
  readonly channelId: string;
  readonly userId: string;
  readonly before: StudioSnapshot;
  readonly after: StudioSnapshot;
}

/** What the desk puts on air, for the play history and the now-playing route. */
export interface DeskAir {
  /** Keeps the play history true to what was heard. Never throws. */
  readonly changed: (change: DeskChange) => Promise<void>;
  /** Takes what the desk has covered out of the history, before it is read. Never throws. */
  readonly settle: (channelId: string) => Promise<void>;
  /** What a live show has on air, from the desk or the Auto-DJ under it; `null` when nobody is live. Never throws. */
  readonly nowPlaying: (channelId: string) => Promise<{ readonly snapshot: NowPlayingSnapshot; readonly updatedAtUtcMs: number } | null>;
}

type Accepted = Extract<StudioSubmitOutcome, { readonly status: "ok" }>;

/** The tags are kept with a load, so the replay names the track even after it left the Library. */
async function noteDesk(replays: ReplayRuntime, library: LibraryRuntime | null, channelId: string, command: StudioCommand): Promise<void> {
  const track = command.type === "deck.load" ? await library?.track?.(command.payload.trackId).catch(() => null) : null;
  // A hidden track keeps its place in the replay without its name.
  const hidden = track ? ((await library?.hidden?.(track).catch(() => true)) ?? track.isJingle) : false;
  const names = track && !hidden ? { title: track.title, artist: track.artist } : { title: "", artist: "" };
  const tags = track ? { track: { ...names, durationMs: track.durationMs, integratedLufs: track.integratedLufs } } : {};
  await replays.desk(channelId, command.seq, studioCommandEffectiveAtUtcMs(command), { type: command.type, payload: { ...command.payload }, ...tags });
}

/** What the desk did goes to the history. */
async function noteAir(deskAir: DeskAir | null, channelId: string, userId: string, { command, before, after }: Accepted): Promise<void> {
  if (deskAir === null || before === undefined || after === undefined) return;
  if (!isDeskChange(command.type) && command.type !== "broadcast.end") return;
  await deskAir.changed({ channelId, userId, before, after });
}

/** A show that starts or ends is noted for its replay, and so is what the desk plays. */
async function noteReplay<TBindings>(services: StudioSessionRouteServices<TBindings> | undefined, bindings: TBindings, channelId: string, userId: string, command: StudioCommand): Promise<void> {
  const replays = services?.resolveReplays?.(bindings) ?? null;
  if (replays === null) return;
  if (command.type === "broadcast.start") await replays.started({ channelId, userId, title: command.payload.title ?? "" });
  else if (command.type === "broadcast.end") await replays.ended(channelId);
  else if (isDeskChange(command.type)) await noteDesk(replays, services?.resolveLibrary?.(bindings) ?? null, channelId, command);
}

/** Notes an accepted command for the history and the show's replay. */
export async function noteCommand<TBindings>(
  services: StudioSessionRouteServices<TBindings> | undefined,
  bindings: TBindings,
  channelId: string,
  userId: string,
  accepted: Accepted,
): Promise<void> {
  await noteAir(services?.resolveDeskAir?.(bindings) ?? null, channelId, userId, accepted);
  await noteReplay(services, bindings, channelId, userId, accepted.command);
}
