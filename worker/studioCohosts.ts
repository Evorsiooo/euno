import { SqlStudioCohostStore } from "../platform/adapters/studio";
import { VOICE_GROUP } from "../platform/settings";
import type { AppServices } from "./app";
import type { StudioCohostRuntime } from "./routes/studioCohosts";

/** The other DJs in a live show: they join it, and its DJ sees them and can remove them. */
export function createStudioCohosts(services: AppServices, now: () => number = Date.now): StudioCohostRuntime {
  const store = new SqlStudioCohostStore(services.usage.database);
  const settings = async () => (await services.settings?.get("voice")) ?? VOICE_GROUP.defaults;
  const lease = (channelId: string) => services.coordinator.getLease(channelId);
  const goneBefore = async () => now() - (await settings()).cohostGoneSeconds * 1_000;

  return {
    async join(channelId, userId) {
      const show = await lease(channelId);
      const voice = services.voiceShows ?? null;
      // The show's own DJ is its host, not a co-host.
      if (show === null || show.holderId === userId || voice === null) return { status: "off" };
      const at = { channelId, userId, leaseEpoch: show.epoch, nowUtcMs: now(), goneBeforeUtcMs: await goneBefore() };
      if (!(await store.enter(at, (await settings()).maxCohosts))) return { status: "refused" };
      // The place is taken first, so the cap holds, and given back when no join comes of it.
      let joined = false;
      try {
        const outcome = await voice.joinAsCohost(channelId, userId);
        joined = outcome.status === "joined";
        return outcome;
      } finally {
        if (!joined) await store.leave(channelId, userId);
      }
    },
    async stillIn(channelId, userId) {
      const show = await lease(channelId);
      return show !== null && store.seen(channelId, userId, show.epoch, now(), await goneBefore());
    },
    leave: (channelId, userId) => store.leave(channelId, userId),
    async list(channelId, holderId) {
      const show = await lease(channelId);
      return show === null || show.holderId !== holderId ? null : store.list(channelId, show.epoch, await goneBefore());
    },
    async remove(channelId, holderId, userId) {
      const show = await lease(channelId);
      if (show === null || show.holderId !== holderId) return false;
      await store.remove(channelId, userId, show.epoch);
      return true;
    },
  };
}
