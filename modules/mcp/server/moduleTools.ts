/** What the optional modules add. A module that is off has none of its tools offered. */
import { z } from "zod";
import { passThrough, route, tool, type Method, type Tool } from "./tools";

const uuid = z.string().uuid();
const shortId = z.string().min(1).max(128);
const time = z.number().int().min(0).describe("UTC milliseconds.");
const range = z.object({ from: time, to: time }).strict();
const radio = "radio:read" as const;
const studio = "studio:control" as const;
const library = "library:write" as const;
const danger = "admin:danger" as const;

type Scope = typeof radio | typeof studio | typeof library | typeof danger;
type Input = z.ZodType<Readonly<Record<string, unknown>>>;
interface Extra {
  readonly input?: Input;
  readonly destructive?: boolean;
  readonly fixed?: Readonly<Record<string, unknown>>;
}

/** The tools of one module, each one route under its own address. */
function of(module: string) {
  return (name: string, title: string, scope: Scope, method: Method, path: string, description: string, { fixed, ...extra }: Extra = {}): Tool =>
    passThrough({ name, title, description, scope, module, ...extra }, method, `/api/modules/${module}/${path}`, fixed);
}

const chat = of("chat");
const calls = of("call-ins");
const requests = of("requests");
const reports = of("reports");
const legal = of("compliance");
const lyrics = of("lyrics");
const keys = of("importers");
const hooks = of("webhooks");
const listeners = of("analytics");
const reactions = of("reactions");
const apps = of("mcp");

const messageId = z.object({ id: z.number().int().positive() }).strict();
const callerId = z.object({ id: uuid }).strict();
const events = z.array(z.string().max(60)).min(1).max(20).describe("The events to send, as list_webhooks names them.");
const claim = z
  .object({ id: uuid.optional().describe("Leave out for a new claim."), receivedDay: z.string(), claimant: z.string().max(200), about: z.string().max(1_000), counterDay: z.string().describe("A date, or empty."), closed: z.boolean() })
  .strict();

const saveClaim = tool(
  { name: "save_claim", title: "Add or change a copyright claim", description: "Records a copyright claim. Send every field.", scope: danger, module: "compliance", input: claim, routes: ["POST /api/modules/compliance/claims/save"], readOnly: false },
  (call, args) => route(call, "POST", "/api/modules/compliance/claims/save", { ...args, id: args["id"] ?? crypto.randomUUID() }),
);

export const moduleTools: readonly Tool[] = [
  chat("read_chat", "Read the chat", radio, "GET", "messages", "The newest chat messages."),
  // A signed-in account writes under its own name; the name sent is not used.
  chat("say_in_chat", "Write in the chat", studio, "POST", "say", "Writes a message in the public chat as the person. Ask them first.", { input: z.object({ text: z.string().min(1).max(1_000) }).strict(), fixed: { name: "DJ" }, destructive: true }),
  chat("delete_chat_message", "Delete a chat message", studio, "POST", "delete", "Removes a message.", { input: messageId, destructive: true }),
  chat("mute_chat_writer", "Mute a chat writer", studio, "POST", "mute", "Mutes whoever wrote a message and removes their messages. Ask the person first.", { input: messageId, destructive: true }),
  chat("list_chat_mutes", "Muted chat writers", danger, "GET", "muted", "Who is muted."),
  chat("unmute_chat_writer", "Unmute a chat writer", danger, "POST", "unmute", "Lets a muted writer write again.", { input: z.object({ id: shortId }).strict() }),

  calls("list_callers", "Callers", studio, "GET", "desk", "Who is calling and whether calls are taken."),
  calls("take_calls", "Open or close calls", studio, "POST", "take", "Starts or stops taking calls in the live show.", { input: z.object({ open: z.boolean() }).strict() }),
  calls("put_caller_on_air", "Put a caller on air", studio, "POST", "air", "Lets listeners hear a caller. Ask the person first.", { input: callerId, destructive: true }),
  calls("mute_caller", "Mute a caller", studio, "POST", "mute", "Mutes or unmutes a caller.", { input: z.object({ id: uuid, muted: z.boolean() }).strict() }),
  calls("end_call", "End a call", studio, "POST", "end", "Ends a call.", { input: callerId, destructive: true }),

  requests("list_requests", "Song requests", studio, "GET", "waiting", "The listener requests waiting.", { fixed: { channelId: "default" } }),
  requests("decide_request", "Play or remove a request", studio, "POST", "decide", "Plays a requested song or removes the request.", { input: z.object({ id: shortId, action: z.enum(["play", "remove"]) }).strict(), fixed: { channelId: "default" } }),
  requests("request_playlists", "Playlists open to requests", danger, "GET", "playlists", "Which playlists listeners may request from."),
  requests("set_request_playlists", "Choose playlists open to requests", danger, "PUT", "playlists", "Sets which playlists listeners may request from.", { input: z.object({ open: z.array(shortId).max(500) }).strict() }),

  reports("list_reports", "Listener reports", danger, "GET", "list", "Reports listeners sent. done: 1 shows the handled ones.", { input: z.object({ done: z.enum(["0", "1"]).optional(), before: z.string().max(90).optional() }).strict() }),
  reports("mark_report", "Mark a report handled", danger, "POST", "done", "Marks a report handled or not.", { input: z.object({ id: shortId, done: z.boolean() }).strict() }),
  reports("mute_reporter", "Mute a reporter", danger, "POST", "mute", "Stops or allows reports from whoever sent one. Ask the person first.", { input: z.object({ id: shortId, muted: z.boolean() }).strict() }),

  legal("song_rights", "A song's rights", danger, "GET", "track", "ISRC, label and whether it is taken off air.", { input: z.object({ trackId: uuid }).strict() }),
  legal("save_song_rights", "Change a song's rights", danger, "POST", "track/rights", "Saves a song's ISRC and label.", { input: z.object({ trackId: uuid, isrc: z.string().max(20), label: z.string().max(200) }).strict() }),
  legal("take_down_song", "Take a song off air", danger, "POST", "track/block", "Takes a song off the air, or puts it back. Ask the person first.", { input: z.object({ trackId: uuid, blocked: z.boolean() }).strict(), destructive: true }),
  legal("plays_report", "Plays in a period", danger, "GET", "plays", "Every song played in a period, for a report.", { input: range }),
  legal("report_details", "Details for a report", danger, "GET", "report-info", "Listening hours and sender details for a period.", { input: range }),
  legal("use_us_limits", "Use the US play limits", danger, "POST", "us-limits", "Sets the song repeat limits of a US webcaster. Ask the person first.", { destructive: true }),
  legal("list_claims", "Copyright claims", danger, "GET", "claims", "The recorded claims."),
  saveClaim,

  lyrics("get_lyrics", "A song's lyrics", library, "GET", "track", "The lyrics saved for a song.", { input: z.object({ trackId: shortId }).strict() }),
  lyrics("save_lyrics", "Save a song's lyrics", library, "PUT", "track", "Saves lyrics, plain or with time stamps.", { input: z.object({ trackId: shortId, text: z.string().min(1).max(500_000) }).strict() }),
  lyrics("remove_lyrics", "Remove a song's lyrics", library, "POST", "track/remove", "Removes lyrics; lookAgain lets the station search for them again.", { input: z.object({ trackId: shortId, lookAgain: z.boolean() }).strict(), destructive: true }),

  keys("list_upload_keys", "Upload keys", danger, "GET", "keys", "The keys other programs use to add music. New keys are made in the Admin pages only."),
  keys("delete_upload_key", "Delete an upload key", danger, "POST", "keys/delete", "Stops a key working. Ask the person first.", { input: callerId, destructive: true }),

  hooks("list_webhooks", "Webhooks", danger, "GET", "addresses", "Addresses the station tells about events."),
  // Only Discord: any other address gets a signing secret, shown once, which belongs on screen and not in a chat.
  hooks("add_webhook", "Add a Discord webhook", danger, "POST", "addresses", "Sends the station's events to a Discord channel. Other addresses are added in the Admin pages. Ask the person first.", { input: z.object({ url: z.string().max(500).regex(/^https:\/\/(discord|discordapp)\.com\/api\/webhooks\//), kind: z.literal("discord"), events }).strict(), destructive: true }),
  hooks("change_webhook", "Change a webhook", danger, "PUT", "addresses", "Changes which events an address gets.", { input: z.object({ id: shortId, events }).strict() }),
  hooks("remove_webhook", "Remove a webhook", danger, "POST", "addresses/remove", "Stops sending to an address. Ask the person first.", { input: z.object({ id: shortId }).strict(), destructive: true }),
  hooks("test_webhook", "Test a webhook", danger, "POST", "addresses/test", "Sends a test message.", { input: z.object({ id: shortId }).strict() }),

  listeners("listeners_now", "Listeners now", danger, "GET", "now", "How many are listening."),
  listeners("listener_report", "Listener figures", danger, "GET", "report", "Listening over the last days.", { input: z.object({ days: z.number().int().min(1).max(1_100).optional() }).strict() }),
  reactions("reaction_counts", "Likes and dislikes", library, "GET", "counts", "The likes and dislikes of a song or replay.", { input: z.object({ kind: z.enum(["track", "replay"]), id: shortId }).strict() }),

  apps("list_connected_apps", "Connected apps", studio, "GET", "connections", "AI apps connected to the station."),
  apps("disconnect_app", "Disconnect an app", studio, "POST", "disconnect", "Ends an AI app's connection (this one too). Ask the person first.", { input: z.object({ id: shortId }).strict(), destructive: true }),
];
