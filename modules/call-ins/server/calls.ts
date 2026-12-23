/** The rules of a call, apart from the routes: who is present, when a call is over, and putting someone out of the room. */
import type { JoinDescriptor } from "../../../platform/contracts";
import type { ModuleContext } from "../../serverTypes";
import { callInsSettings as settings } from "./settings";
import { claimJoin, deskShow, findCaller, keepJoin, markEnded, openCallers, releaseJoin, type Caller } from "./store";

async function removeFromRoom(context: ModuleContext, participantId: string, room: NonNullable<Caller["room"]>): Promise<void> {
  if (context.voice === null) return;
  await context.voice.remove(room.providerId, room.roomRef, { participantId, memberId: room.memberId });
}

/** Asks the voice service to stop, or allow again, the sound of a caller who has a way into the room. */
export async function setRoomMute(context: ModuleContext, id: string, muted: boolean): Promise<void> {
  const room = (await findCaller(context.database, id))?.room ?? null;
  if (room === null || context.voice === null) return;
  await context.voice.setMuted(room.providerId, room.roomRef, { participantId: id, memberId: room.memberId }, muted);
}

/** Ends a call: marks it, then puts the caller out of the voice room if they were given a way in. */
export async function endCall(context: ModuleContext, id: string): Promise<void> {
  await markEnded(context.database, id);
  // Read after marking, so a join saved just before is seen; one saved later is refused.
  const room = (await findCaller(context.database, id))?.room ?? null;
  if (room !== null) await removeFromRoom(context, id, room);
}

/** Whether calls are being taken: the DJ switched them on for the show that is running, and it can still take a voice. */
export async function takingCalls(context: ModuleContext): Promise<boolean> {
  const show = (await context.voice?.show()) ?? null;
  return show !== null && show.providerId !== null && (await deskShow(context.database)) === show.id;
}

/**
 * Who is waiting or on air now. A call is ended on the way when the caller's browser stopped asking, when it is past
 * its longest time, or when the show it was made to is over.
 */
export async function currentCallers(context: ModuleContext, now: number): Promise<readonly Caller[]> {
  const callers = await openCallers(context.database);
  if (callers.length === 0) return callers;
  const { goneSeconds, callMaxMinutes } = await context.readSettings(settings);
  const show = (await context.voice?.show()) ?? null;
  const isOver = (caller: Caller) => caller.showId !== show?.id || now - caller.seenMs > goneSeconds * 1_000 || (caller.airedMs !== null && now - caller.airedMs > callMaxMinutes * 60_000);
  const over = callers.filter(isOver);
  for (const caller of over) await endCall(context, caller.id);
  return callers.filter((caller) => !over.includes(caller));
}

/** The join the caller already has, while it is on the show's voice service and not about to run out. */
function stillGood(caller: Caller, providerId: string, renewBeforeMs: number, now: number): JoinDescriptor | null {
  const { join } = caller;
  return join !== null && join.providerId === providerId && join.expiresAtUtcMs - renewBeforeMs > now ? join : null;
}

/** Fetches a new join and saves it. Null when there is none, or the call was ended while it was on its way. */
async function freshJoin(context: ModuleContext, caller: Caller): Promise<JoinDescriptor | null> {
  const join = (await context.voice?.join(caller.id)) ?? null;
  if (join === null) {
    await releaseJoin(context.database, caller.id);
    return null;
  }
  const room = { providerId: join.providerId, roomRef: join.roomRef, memberId: join.memberId ?? null };
  if (!(await keepJoin(context.database, caller.id, join))) {
    await removeFromRoom(context, caller.id, room);
    return null;
  }
  // The person they were in the room before is taken out, unless the new join is that same person.
  const old = caller.room;
  if (old !== null && (old.providerId !== room.providerId || old.memberId !== room.memberId)) await removeFromRoom(context, caller.id, old);
  return join;
}

/**
 * The caller's way into the show's voice room, or null. The one they have is given again while it is good, so asking
 * repeatedly uses no more voice minutes and adds no second person to the room.
 */
export async function joinFor(context: ModuleContext, caller: Caller, now: number): Promise<JoinDescriptor | null> {
  const providerId = ((await context.voice?.show()) ?? null)?.providerId ?? null;
  if (providerId === null) return null;
  const { renewBeforeSeconds, goneSeconds } = await context.readSettings(settings);
  const held = stillGood(caller, providerId, renewBeforeSeconds * 1_000, now);
  if (held !== null) return held;
  return (await claimJoin(context.database, caller.id, caller.join, now - goneSeconds * 1_000, now)) ? freshJoin(context, caller) : null;
}
