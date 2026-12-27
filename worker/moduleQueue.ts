/** What a module may do with the running order (`ModuleQueue`): the same paths a DJ's own queue changes take. */
import type { ModuleQueue, QueueChange } from "../modules/serverTypes";
import { STUDIO_PROTOCOL_GROUP } from "../platform/settings";
import type { AppServices } from "./app";
import { logError } from "./http/log";
import type { AutoDjRuntime } from "./routes/timeline";

export function createModuleQueue(services: AppServices, autoDj: AutoDjRuntime | null): ModuleQueue {
  const delayMs = async (): Promise<number> => ((await services.settings?.get("studioProtocol")) ?? STUDIO_PROTOCOL_GROUP.defaults).queueDelaySeconds * 1_000;
  const liveShow = async (channelId: string) => {
    const sync = await services.studioSessions?.sync(channelId);
    return sync?.status === "ok" && sync.live ? sync : null;
  };
  type Command = { readonly type: "autodj.queue"; readonly payload: { readonly trackId: string; readonly position: "next" | "end" } } | QueueChange;
  const apply = async (channelId: string, command: Command): Promise<boolean> => {
    if (autoDj === null) return false;
    try {
      await autoDj.change(channelId, command as Parameters<AutoDjRuntime["change"]>[1], await delayMs());
      return true;
    } catch (error) {
      logError("module_queue_error", error);
      return false;
    }
  };

  const add = (channelId: string, trackId: string, position: "next" | "end") => apply(channelId, { type: "autodj.queue", payload: { trackId, position } });
  /** Sent as the DJ's own command, so listeners hear of the change the way they hear of any other. */
  const asDj = async (channelId: string, show: NonNullable<Awaited<ReturnType<typeof liveShow>>>, userId: string, command: Command) => {
    // With the decks on, listeners hear the desk, not the queue: the change would pass unheard.
    if (show.snapshot.mode === "dj_desk") return "desk";
    const lease = await services.coordinator.getLease(channelId);
    if (lease === null || lease.holderId !== userId) return "not_yours";
    const outcome = await services.studioSessions!.submit({ channelId, holderId: userId, epoch: lease.epoch, sessionId: show.sessionId, rawCommand: command });
    if (outcome.status !== "ok") return "unavailable";
    return (await apply(channelId, command)) ? "ok" : "unavailable";
  };

  return {
    async show(channelId) {
      const show = await liveShow(channelId);
      return show === null ? null : show.snapshot.mode === "dj_desk" ? "desk" : "voice";
    },
    append: (channelId, trackId) => add(channelId, trackId, "end"),
    async playNext(channelId, trackId, userId) {
      const show = await liveShow(channelId);
      // Off air nobody has to be told at once, so the song goes after what is planned and nothing jumps.
      if (show === null) return (await add(channelId, trackId, "end")) ? "ok" : "unavailable";
      return asDj(channelId, show, userId, { type: "autodj.queue", payload: { trackId, position: "next" } });
    },
    async change(channelId, change, userId) {
      const show = await liveShow(channelId);
      return show === null ? "off_air" : asDj(channelId, show, userId, change);
    },
  };
}
