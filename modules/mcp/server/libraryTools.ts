/** The Library, playlists and pictures. */
import { z } from "zod";
import { PLAYLIST_MODES } from "../../../platform/contracts";
import { hashOf, randomToken } from "./common";
import { mcpSettings } from "./settings";
import * as store from "./store";
import { done, failed, passThrough, route, tool, type Tool, type ToolCall } from "./tools";

const id = z.string().regex(/^[0-9a-f-]{36}$/);
const after = z.string().max(60).optional().describe("The `next` value of the page before.");
const trackIds = z.array(id).min(1).max(500);
const cue = z.number().int().min(0).nullable();
const library = "library:write" as const;

const playlist = z
  .object({
    id: id.optional().describe("Leave out to make a new playlist."),
    name: z.string().max(500),
    mode: z.enum(PLAYLIST_MODES),
    interval: z.number().int().nullable(),
    weight: z.number().int(),
    jingleMode: z.boolean(),
    enabled: z.boolean(),
    hours: z
      .object({
        days: z.array(z.number().int()).max(7),
        windows: z.array(z.object({ fromMinute: z.number().int(), toMinute: z.number().int() }).strict()).max(200),
        fromDate: z.string().max(10).nullable(),
        toDate: z.string().max(10).nullable(),
      })
      .strict()
      .nullable()
      .optional()
      .describe("When it plays. Leave out to keep what is saved."),
  })
  .strict();

export interface PictureTarget {
  readonly ownerKind: "show" | "station_logo" | "track_cover" | "avatar";
  readonly ownerId: string;
}

/** The right each kind of picture needs, as on screen. */
const PICTURE_RIGHTS = { show: "schedule:write", station_logo: "admin:danger", track_cover: "library:write", avatar: "studio:control" } as const;
const pictureKind = z.enum(["show", "station_logo", "track_cover", "avatar"]);
const ownerId = z.string().regex(/^[0-9a-z-]{1,64}$/);
const anyPictureRight = ["library:write", "schedule:write", "admin:danger", "studio:control"] as const;

/** A picture often exists only on the person's own device, so the app hands them a link to add it. */
async function askForImage(call: ToolCall, args: Readonly<Record<string, unknown>>) {
  const { ownerKind, ownerId: asked = "" } = args as unknown as PictureTarget;
  const account = await call.context.app.account(call.actor);
  if (account === null || !account.permissions.includes(PICTURE_RIGHTS[ownerKind])) return failed("Not allowed.");
  // A profile picture is only ever the person's own.
  const ownerId = ownerKind === "avatar" ? account.userId : asked;
  if (ownerId === "") return failed("Say which one it is for: ownerId is missing.");
  const { pictureLinkMinutes } = await call.context.readSettings(mcpSettings);
  const code = randomToken();
  const now = Date.now();
  await store.addCode(call.context.database, { hash: await hashOf(code), purpose: "picture", userId: account.userId, data: { ownerKind, ownerId }, expiresAt: now + pictureLinkMinutes * 60_000 }, now);
  return done({ link: `${call.origin}/connect-ai?picture=${code}`, note: `Ask the person to open the link and choose the picture. It works once, for ${pictureLinkMinutes} minutes.` });
}

const searched = z.object({ search: z.string().max(200).optional(), jingle: z.enum(["yes", "no"]).optional(), after }).strict();

/** The whole Library with the right to change it, else what a DJ finds in the Studio. */
async function searchSongs(call: ToolCall, args: Readonly<Record<string, unknown>>) {
  const account = await call.context.app.account(call.actor);
  return account?.permissions.includes("library:write") === true ? route(call, "GET", "/api/admin/library", args) : route(call, "GET", "/api/studio/tracks", { ...args, channelId: "default" });
}

export const libraryTools: readonly Tool[] = [
  tool(
    { name: "search_songs", title: "Search songs", description: "Songs in the Library, with their ids. Returns one page at a time.", scope: ["library:write", "studio:control"], input: searched, routes: ["GET /api/admin/library", "GET /api/studio/tracks"] },
    searchSongs,
  ),
  passThrough(
    {
      name: "update_song",
      title: "Change a song",
      description: "Saves a song's title, artist, album and cue points. Send every field: read the song with search_songs first.",
      scope: library,
      input: z
        .object({ id, title: z.string().max(1_000), artist: z.string().max(1_000), album: z.string().max(1_000), cues: z.object({ startMs: cue, introMs: cue, outroMs: cue, endMs: cue }).strict(), isJingle: z.boolean(), allowLoopMix: z.boolean() })
        .strict(),
    },
    "POST",
    "/api/admin/library/edit",
  ),
  passThrough({ name: "delete_songs", title: "Delete songs", description: "Moves songs to the trash. A person can put them back until they are deleted for good. Ask the person first.", scope: library, destructive: true, input: z.object({ ids: trackIds }).strict() }, "POST", "/api/admin/library/delete"),
  passThrough({ name: "list_playlists", title: "List playlists", description: "Every playlist with its rules and id.", scope: library }, "GET", "/api/admin/playlists"),
  passThrough({ name: "playlist_songs", title: "Songs in a playlist", description: "The songs of one playlist, one page at a time.", scope: library, input: z.object({ id, after }).strict() }, "GET", "/api/admin/playlists/tracks"),
  passThrough({ name: "save_playlist", title: "Make or change a playlist", description: "Saves a playlist's name and rules. Send every field.", scope: library, input: playlist }, "POST", "/api/admin/playlists/save"),
  passThrough({ name: "delete_playlist", title: "Delete a playlist", description: "Deletes a playlist. Its songs stay in the Library. Ask the person first.", scope: library, destructive: true, input: z.object({ id }).strict() }, "POST", "/api/admin/playlists/delete"),
  passThrough({ name: "add_to_playlist", title: "Add songs to a playlist", description: "Adds Library songs to a playlist.", scope: library, input: z.object({ id, trackIds }).strict() }, "POST", "/api/admin/playlists/tracks/add"),
  passThrough({ name: "remove_from_playlist", title: "Take songs off a playlist", description: "Takes songs off a playlist. They stay in the Library.", scope: library, input: z.object({ id, trackIds }).strict() }, "POST", "/api/admin/playlists/tracks/remove"),
  passThrough(
    { name: "move_in_playlist", title: "Reorder a playlist", description: "Moves one song of a playlist up or down.", scope: library, input: z.object({ id, trackId: id, direction: z.enum(["up", "down"]) }).strict() },
    "POST",
    "/api/admin/playlists/tracks/move",
  ),
  passThrough(
    { name: "look_up_song", title: "Look up song details", description: "Asks the public music catalogue about a title and artist, when the station has that switched on.", scope: library, input: z.object({ title: z.string().max(300), artist: z.string().max(300) }).strict() },
    "POST",
    "/api/admin/library/lookup",
  ),
  passThrough({ name: "list_trash", title: "Songs in the trash", description: "Deleted songs that can still be put back.", scope: library, input: z.object({ after: z.string().max(60).optional() }).strict() }, "GET", "/api/admin/trash"),
  passThrough({ name: "restore_from_trash", title: "Put deleted songs back", description: "Puts songs back from the trash. Find their ids with list_trash.", scope: library, input: z.object({ ids: z.array(z.string().max(64)).min(1).max(90) }).strict() }, "POST", "/api/admin/trash/restore"),
  passThrough({ name: "restore_taken_down", title: "Put a taken-down song back on air", description: "Undoes a takedown of one song. Ask the person first.", scope: "admin:danger", input: z.object({ id }).strict() }, "POST", "/api/admin/library/restore"),
  tool(
    {
      name: "ask_for_image",
      title: "Ask for a picture",
      description: "Makes a one-time link where the person adds a picture: a song's cover, a show's picture, the station logo (ownerId `station`) or their own profile picture (no ownerId).",
      // Each kind of picture needs its own right, checked when asked.
      scope: anyPictureRight,
      input: z.object({ ownerKind: pictureKind, ownerId: ownerId.optional() }).strict(),
      routes: ["POST /api/admin/images/start", "POST /api/admin/images/attach"],
      readOnly: false,
    },
    askForImage,
  ),
  passThrough(
    { name: "remove_picture", title: "Remove a picture", description: "Removes a picture. For your own profile picture, ownerId is the id from who_am_i. Ask the person first.", scope: anyPictureRight, destructive: true, input: z.object({ ownerKind: pictureKind, ownerId }).strict() },
    "POST",
    "/api/admin/images/remove",
  ),
];
