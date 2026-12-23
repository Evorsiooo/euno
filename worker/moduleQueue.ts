/** What a module may do with the running order (`ModuleQueue`): the same paths a DJ's own queue changes take. */
import type { ModuleQueue } from "../modules/serverTypes";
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
  const add = async (channelId: string, trackId: string, position: "next" | "end"): Promise<boolean> => {
    if (autoDj === null) return false;
    try {
      await autoDj.change(channelId, { type: "autodj.queue", payload: { trackId, position } } as Parameters<AutoDjRuntime["change"]>[1], await delayMs());
      return true;
    } catch (error) {
      logError("module_queue_error", error);
      return false;
    }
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
      // With the decks on, listeners hear the desk, not the queue: the song would pass unheard.
      if (show.snapshot.mode === "dj_desk") return "desk";
      const lease = await services.coordinator.getLease(channelId);
      if (lease === null || lease.holderId !== userId) return "not_yours";
      // Sent as the DJ's own command, so listeners hear of the change the way they hear of any other.
      const outcome = await services.studioSessions!.submit({
        channelId,
        holderId: userId,
        epoch: lease.epoch,
        sessionId: show.sessionId,
        rawCommand: { type: "autodj.queue", payload: { trackId, position: "next" } },
      });
      if (outcome.status !== "ok") return "unavailable";
      return (await add(channelId, trackId, "next")) ? "ok" : "unavailable";
    },
  };
}
