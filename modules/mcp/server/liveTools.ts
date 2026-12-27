/** The Studio: the live show, what plays next, replays, and who the person is. */
import { z } from "zod";
import type { QueueChange } from "../../serverTypes";
import { done, failed, passThrough, tool, type Tool, type ToolCall } from "./tools";

const studio = "studio:control" as const;
const channel = { channelId: "default" };
const replayId = z.string().min(1).max(64);

/** The screens for what only a browser can do: the person opens them. */
const SCREENS = {
  upload_songs: "/admin/library",
  go_live_and_mix: "/studio",
  audio_check: "/studio/audio-check",
  storage_and_keys: "/admin/settings/storage",
  backups: "/admin/settings/storage?view=backups",
  voice_keys: "/admin/settings/voice",
  sign_in_and_security: "/admin/settings/advanced",
  // Name, password and picture open from the account menu, which every staff screen has.
  your_account: "/studio",
  people_and_reset_codes: "/admin/users",
  modules: "/admin/settings/modules",
  updates: "/admin/settings/updates",
  all_settings: "/admin/settings",
} as const;

const queueChange = z.object({ action: z.enum(["skip", "remove", "move_up", "move_down", "move_top", "pause", "resume"]), itemId: z.string().max(128).optional() }).strict();

const MOVES: Readonly<Record<string, "up" | "down" | "top">> = { move_up: "up", move_down: "down", move_top: "top" };

function changeOf({ action, itemId }: z.infer<typeof queueChange>): QueueChange | null {
  if (action === "skip" || action === "pause" || action === "resume") return { type: `autodj.${action}`, payload: {} };
  if (itemId === undefined) return null;
  const direction = MOVES[action];
  return direction === undefined ? { type: "autodj.remove", payload: { itemId } } : { type: "autodj.move", payload: { itemId, direction } };
}

const REFUSED = {
  off_air: "This only works while you run a live show.",
  not_yours: "Somebody else is running the live show.",
  desk: "The DJ is mixing on the decks, so nothing can be changed from outside.",
  unavailable: "That did not work. Try again later.",
} as const;

/** The items of the running order that can still be changed. */
async function upcoming(call: ToolCall): Promise<readonly string[]> {
  const { body } = await call.context.app.call(call.bindings, call.actor, { method: "GET", origin: call.origin, path: "/api/studio/queue", input: channel });
  const items = (body as { items?: { itemId: string; changeable: boolean }[] } | null)?.items ?? [];
  return items.filter((item) => item.changeable).map((item) => item.itemId);
}

async function changeQueue(call: ToolCall, args: Readonly<Record<string, unknown>>) {
  const account = await call.context.app.account(call.actor);
  if (account === null) return failed("Not allowed.");
  const change = changeOf(args as z.infer<typeof queueChange>);
  if (change === null) return failed("Say which item: take its id from live_queue.");
  // An item that already played or never existed would otherwise be reported as changed.
  if ("itemId" in change.payload && !(await upcoming(call)).includes(change.payload.itemId)) return failed("That item cannot be changed. Read live_queue again.");
  const result = await call.context.queue.change("default", change, account.userId);
  if (result !== "ok") return failed(REFUSED[result]);
  await call.context.app.record(call.actor, { action: "ai.queue_changed", target: null });
  return done({ changed: true });
}

export const liveTools: readonly Tool[] = [
  passThrough({ name: "who_am_i", title: "Who am I", description: "The signed-in account: id, name and role.", scope: "radio:read" }, "GET", "/api/auth/session"),
  passThrough({ name: "live_queue", title: "What plays next", description: "What is playing and what comes after it, with the item ids.", scope: studio }, "GET", "/api/studio/queue", channel),
  tool(
    {
      name: "change_queue",
      title: "Change what plays next",
      description: "During your own live show: skip the song, pause or resume the music, or remove or move an upcoming item. Item ids come from live_queue.",
      scope: studio,
      input: queueChange,
      routes: [],
      readOnly: false,
    },
    changeQueue,
  ),
  passThrough(
    { name: "end_live_show_lock", title: "Take the desk from a DJ", description: "Releases the live desk that another DJ holds, so someone else can take over. Ask the person first.", scope: "admin:danger", destructive: true },
    "POST",
    "/api/studio/lease/release",
    { ...channel, force: true },
  ),
  passThrough({ name: "list_cohosts", title: "Co-hosts", description: "Who is co-hosting your live show.", scope: studio, readOnly: true }, "POST", "/api/studio/cohosts/list", channel),
  passThrough({ name: "remove_cohost", title: "Remove a co-host", description: "Takes a co-host out of your live show. Ask the person first.", scope: studio, destructive: true, input: z.object({ userId: z.string().min(1).max(256) }).strict() }, "POST", "/api/studio/cohosts/remove", channel),
  passThrough({ name: "list_replays", title: "Replays", description: "Recorded shows you may work on. `before` pages back in time.", scope: studio, input: z.object({ before: z.number().int().min(0).optional() }).strict() }, "GET", "/api/studio/replays", channel),
  passThrough(
    {
      name: "update_replay",
      title: "Change a replay",
      description: "Changes a replay's title or description, publishes or hides it, or allows jumping in it.",
      scope: studio,
      input: z.object({ id: replayId, title: z.string().max(500).optional(), description: z.string().max(5_000).optional(), published: z.boolean().optional(), allowJumping: z.boolean().optional() }).strict(),
    },
    "POST",
    "/api/studio/replays/update",
    channel,
  ),
  passThrough({ name: "delete_replay", title: "Delete a replay", description: "Deletes a replay for good. Ask the person first.", scope: studio, destructive: true, input: z.object({ id: replayId }).strict() }, "POST", "/api/studio/replays/delete", channel),
  tool(
    {
      name: "screen_link",
      title: "Link to a screen",
      description: "For what only the person can do in their browser (uploading audio files, going live, keys and passwords): the address of the right screen to give them.",
      scope: studio,
      input: z.object({ screen: z.enum(Object.keys(SCREENS) as [keyof typeof SCREENS, ...(keyof typeof SCREENS)[]]) }).strict(),
      routes: [],
      readOnly: true,
    },
    (call, args) => Promise.resolve(done({ link: `${call.origin}${SCREENS[args["screen"] as keyof typeof SCREENS]}` })),
  ),
];
