/** Reading the station, finding what is wrong, and putting a song on air. */
import { z } from "zod";
import { done, failed, passThrough, route, tool, type Tool, type ToolCall } from "./tools";

const id = z.string().regex(/^[0-9a-f-]{36}$/);
const channel = z.object({ channelId: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/).optional().describe("Leave out for the main channel.") }).strict();

async function read(call: ToolCall, path: string): Promise<unknown> {
  const { status, body } = await call.context.app.call(call.bindings, call.actor, { method: "GET", origin: call.origin, path });
  return status < 400 ? body : "could not be read";
}

/** What an admin would look at when the radio seems wrong. Parts the account may not see are left out. */
async function checkRadio(call: ToolCall) {
  const account = await call.context.app.account(call.actor);
  const parts: Record<string, string> = { nowPlaying: "/api/now-playing", schedule: "/api/schedule" };
  if (account?.permissions.includes("library:write")) parts.library = "/api/admin/library";
  if (account?.permissions.includes("admin:danger")) Object.assign(parts, { voice: "/api/admin/on-air", usage: "/api/admin/usage" });
  const entries = await Promise.all(Object.entries(parts).map(async ([name, path]) => [name, await read(call, path)] as const));
  return done(Object.fromEntries(entries));
}

async function queueSong(call: ToolCall, { trackId }: Readonly<Record<string, unknown>>) {
  const account = await call.context.app.account(call.actor);
  if (account === null) return failed("Not allowed.");
  if (!(await call.context.describeTracks([trackId as string])).has(trackId as string)) return failed("Not found.");
  const show = await call.context.queue.show("default");
  if (show === "desk") return failed("The DJ is mixing on the decks, so nothing can be added from outside.");
  if (show === null) {
    if (!(await call.context.queue.append("default", trackId as string))) return failed("That did not work. Try again later.");
  } else {
    const result = await call.context.queue.playNext("default", trackId as string, account.userId);
    if (result === "not_yours") return failed("Somebody else is running the live show.");
    if (result !== "ok") return failed("That did not work. Try again later.");
  }
  await call.context.app.record(call.actor, { action: "ai.song_queued", target: null });
  return done({ queued: true, when: show === null ? "after the music already planned" : "next in the live show" });
}

export const stationTools: readonly Tool[] = [
  tool({ name: "now_playing", title: "What is playing", description: "The song on air now, or that the station is offline.", scope: "radio:read", routes: ["GET /api/now-playing"] }, (call) => route(call, "GET", "/api/now-playing")),
  tool({ name: "schedule", title: "Coming shows", description: "The public schedule of coming shows, with times in UTC milliseconds and the station's time zone.", scope: "radio:read", routes: ["GET /api/schedule"] }, (call) => route(call, "GET", "/api/schedule")),
  passThrough({ name: "recent_songs", title: "Recently played", description: "The songs played most recently.", scope: "radio:read", input: channel }, "GET", "/api/history/recent"),
  tool({ name: "check_radio", title: "Check the radio", description: "Reads what is needed to find out why the radio seems wrong: what is on air, coming shows, the Library, live voice and usage limits.", scope: "radio:read", routes: ["GET /api/now-playing", "GET /api/schedule"] }, checkRadio),
  tool({ name: "queue_song", title: "Put a song on air", description: "Plays a Library song: next in your own live show, or after the planned music when nobody is live. Find the id with search_songs.", scope: "studio:control", input: z.object({ trackId: id }).strict(), routes: [], readOnly: false }, queueSong),
];
