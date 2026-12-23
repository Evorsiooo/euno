/** The rules of a call, apart from the routes: who is present, when a call is over, and putting someone out of the room. */
import type { ModuleContext } from "../../serverTypes";
import { callInsSettings as settings } from "./settings";
import { deskIsOpen, markEnded, presentCallers, setDeskOpen, type Caller } from "./store";

/** Ends a call: marks it, and puts the caller out of the voice room if they were given a way in. */
export async function endCall(context: ModuleContext, caller: Caller): Promise<void> {
  await markEnded(context.database, caller.id);
  if (caller.room === null || context.voice === null) return;
  const { providerId, roomRef, memberId } = caller.room;
  await context.voice.remove(providerId, roomRef, { participantId: caller.id, memberId });
}

/** Whether calls are being taken: the DJ switched them on and the show can still take a voice. A show that is over switches them off. */
export async function takingCalls(context: ModuleContext): Promise<boolean> {
  if (context.voice === null || !(await deskIsOpen(context.database))) return false;
  if ((await context.voice.liveProvider()) !== null) return true;
  await setDeskOpen(context.database, false);
  return false;
}

/** Who is waiting or on air now. A call past its longest time is ended on the way. */
export async function currentCallers(context: ModuleContext, now: number): Promise<readonly Caller[]> {
  const { goneSeconds, callMaxMinutes } = await context.readSettings(settings);
  const present = await presentCallers(context.database, now - goneSeconds * 1_000);
  const over = present.filter((caller) => caller.status === "air" && caller.airedMs !== null && now - caller.airedMs > callMaxMinutes * 60_000);
  for (const caller of over) await endCall(context, caller);
  return present.filter((caller) => !over.includes(caller));
}
