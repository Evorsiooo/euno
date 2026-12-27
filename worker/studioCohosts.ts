import { normalizeUsername, SqlUserStore } from "../platform/adapters/auth";
import { permissionsForRole } from "../platform/contracts";
import { SqlStudioCohostStore } from "../platform/adapters/studio";
import { VOICE_GROUP } from "../platform/settings";
import type { AppServices } from "./app";
import type { CohostJoinOutcome, StudioCohostRuntime } from "./routes/studioCohosts";

/** Notes where a join leads, so the DJ can put the person out again; a join that no longer stands is not handed out. */
async function keepJoin(store: SqlStudioCohostStore, voice: NonNullable<AppServices["voiceShows"]>, outcome: Awaited<ReturnType<NonNullable<AppServices["voiceShows"]>["joinAsCohost"]>>, at: { channelId: string; userId: string; leaseEpoch: number }): Promise<CohostJoinOutcome> {
  if (outcome.status !== "joined") return outcome;
  const { providerId, roomRef, memberId = null } = outcome.join;
  const kept = await store.noteRoom(at.channelId, at.userId, at.leaseEpoch, { providerId, roomRef, memberId });
  if (kept === "kept") return outcome;
  // They left while it was being made: give no join, and do not ban them from coming back.
  if (kept === "left") return { status: "ended" };
  // The DJ removed them while the join was being made.
  await voice.removeFrom(providerId, roomRef, { participantId: at.userId, memberId });
  return { status: "refused" };
}

/** The other DJs in a live show: they join it, and its DJ sees them and can remove them. */
export function createStudioCohosts(services: AppServices, now: () => number = Date.now): StudioCohostRuntime {
  const store = new SqlStudioCohostStore(services.usage.database);
  const settings = async () => (await services.settings?.get("voice")) ?? VOICE_GROUP.defaults;
  const lease = (channelId: string) => services.coordinator.getLease(channelId);
  const goneBefore = async () => now() - (await settings()).cohostGoneSeconds * 1_000;

  return {
    async join(channelId, userId, onShow) {
      const show = await lease(channelId);
      // The show's own DJ is its host, not a co-host.
      if (show === null || show.holderId === userId) return { status: "ended" };
      // Who may co-host: the DJs on the show that is on now, and whoever its host asked in.
      if (!((await store.invited(channelId, userId, show.epoch)) || (await onShow(show.holderId)))) return { status: "refused" };
      const voice = services.voiceShows ?? null;
      if (voice === null) return { status: "off" };
      const at = { channelId, userId, leaseEpoch: show.epoch, nowUtcMs: now(), goneBeforeUtcMs: await goneBefore() };
      // The place is taken first, so the cap holds, and given back when a newcomer gets no join. One already in the show
      // keeps their place when a renewal fails.
      const already = await store.seen(channelId, userId, show.epoch, at.nowUtcMs, at.goneBeforeUtcMs);
      if (!(await store.enter(at, (await settings()).maxCohosts))) return { status: "refused" };
      let joined = false;
      try {
        const outcome = await voice.joinAsCohost(channelId, userId);
        joined = outcome.status === "joined";
        return await keepJoin(store, voice, outcome, { channelId, userId, leaseEpoch: show.epoch });
      } finally {
        if (!joined && !already) await store.leave(channelId, userId);
      }
    },
    async state(channelId, userId) {
      const show = await lease(channelId);
      const voice = services.voiceShows ?? null;
      if (show === null || voice === null || !(await store.seen(channelId, userId, show.epoch, now(), await goneBefore()))) return { in: false };
      // Where the voice is now, so the co-host's browser follows a provider switch.
      const { activeProviderId, listenersPaused } = await voice.cohostState(channelId);
      // A co-host never prepares the next provider: only the DJ's join does.
      return { in: true, activeProviderId, plan: "stay", listenersPaused };
    },
    leave: (channelId, userId) => store.leave(channelId, userId),
    async list(channelId, holderId) {
      const show = await lease(channelId);
      return show === null || show.holderId !== holderId ? null : store.list(channelId, show.epoch, await goneBefore());
    },
    async invite(channelId, holderId, username) {
      const show = await lease(channelId);
      if (show === null || show.holderId !== holderId) return "not_live";
      const person = await new SqlUserStore(services.usage.database).findByUsername(normalizeUsername(username));
      if (person === null || person.id === holderId || !permissionsForRole(person.role).includes("studio:control")) return "unknown";
      await store.invite(channelId, person.id, show.epoch);
      return "invited";
    },
    async remove(channelId, holderId, userId) {
      const show = await lease(channelId);
      if (show === null || show.holderId !== holderId) return false;
      await store.remove(channelId, userId, show.epoch);
      const voice = services.voiceShows ?? null;
      // Put out at the provider too, so it does not rest on their own page leaving.
      for (const room of await store.rooms(channelId, userId, show.epoch)) {
        await voice?.removeFrom(room.providerId, room.roomRef, { participantId: userId, memberId: room.memberId });
      }
      return true;
    },
  };
}
