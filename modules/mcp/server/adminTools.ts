/** The schedule, people, station settings and the Audit log. */
import { z } from "zod";
import { failed, passThrough, route, tool, type Tool } from "./tools";

const id = z.string().regex(/^[0-9a-f-]{36}$/);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("YYYY-MM-DD in the station's time zone.");
const time = z.number().int().min(0).optional().describe("UTC milliseconds.");
const username = z.string().min(1).max(256);
const role = z.enum(["admin", "dj", "listener"]);
/** A settings group's name as it stands in its address. */
const group = z.string().regex(/^[A-Za-z][A-Za-z0-9-]{0,40}$/).describe("A group name from settings_groups, or `module-<id>` for a module.");
const schedule = "schedule:write" as const;
const danger = "admin:danger" as const;

const show = z
  .object({
    id: id.optional().describe("Leave out to make a new show."),
    title: z.string().max(500),
    description: z.string().max(5_000),
    djIds: z.array(id).max(50),
    startDate: date,
    startTime: z.string().regex(/^\d{2}:\d{2}$/),
    durationMinutes: z.number().int(),
    repeat: z.enum(["none", "weekly", "biweekly"]),
    untilDate: date.nullable(),
    skipDates: z.array(date).max(500),
    playlistId: id.nullable().optional(),
  })
  .strict();

const limitKey = { scope: z.string().max(64), provider: z.string().max(64), metric: z.string().max(64) };
const limit = z.number().int().min(0).nullable();
const usageChange = z
  .object({
    settings: z.object({ limitsEnabled: z.boolean(), protectionEnabled: z.boolean(), cacheSeconds: z.number().int(), flushIntervalSeconds: z.number().int() }).strict().optional(),
    upsertLimits: z.array(z.object({ ...limitKey, softLimit: limit, hardLimit: limit, enabled: z.boolean() }).strict()).max(50).optional(),
    deleteLimits: z.array(z.object(limitKey).strict()).max(50).optional(),
  })
  .strict();
const plans = z.object({ presetIds: z.array(z.string().max(64)).min(1).max(20) }).strict();
const cleanup = z.object({ enabled: z.boolean(), intervalSeconds: z.number().int(), batchSize: z.number().int(), maxBatchesPerRun: z.number().int(), expiryGraceSeconds: z.number().int() }).strict();

export const adminTools: readonly Tool[] = [
  passThrough({ name: "save_limits", title: "Change usage limits", description: "Changes usage limits and their switches. Read them with usage first. Ask the person first.", scope: danger, destructive: true, input: usageChange }, "PUT", "/api/admin/usage"),
  passThrough({ name: "apply_plans", title: "Use a plan's limits", description: "Copies the limits of the chosen provider plans (listed by usage) into the station's limits. Ask the person first.", scope: danger, destructive: true, input: plans }, "POST", "/api/admin/usage/preset"),
  passThrough({ name: "keep_limits", title: "Keep your own limits", description: "Keeps the station's numbers when a plan's numbers changed, and stops reporting the change.", scope: danger, input: plans }, "POST", "/api/admin/usage/preset/keep"),
  passThrough({ name: "get_cleanup", title: "Cleanup settings", description: "How expired data is cleared away.", scope: danger }, "GET", "/api/admin/cleanup"),
  passThrough({ name: "save_cleanup", title: "Change cleanup settings", description: "Saves how expired data is cleared away. Send every field. Ask the person first.", scope: danger, destructive: true, input: cleanup }, "PUT", "/api/admin/cleanup"),
  passThrough(
    { name: "play_history", title: "Play history", description: "What was played, newest first.", scope: danger, input: z.object({ from: time, to: time, jingles: z.enum(["0", "1"]).optional() }).strict() },
    "GET",
    "/api/admin/history",
  ),
  passThrough({ name: "on_air_status", title: "Live show and voice", description: "Whether a live show is running and how its voice is doing.", scope: danger }, "GET", "/api/admin/on-air"),
  passThrough({ name: "setup_steps", title: "Setup steps", description: "Which first-run setup steps are done.", scope: danger }, "GET", "/api/admin/setup"),
  passThrough({ name: "storage_status", title: "Storage", description: "Where files are kept and how full each place is. Changed in the Admin pages only.", scope: danger }, "GET", "/api/admin/storage"),
  passThrough({ name: "outside_services", title: "Outside services", description: "Which outside services are set up (never their keys). Changed in the Admin pages only.", scope: danger }, "GET", "/api/admin/connections"),
  passThrough({ name: "check_for_updates", title: "Check for updates", description: "The newest release. Installing is done in the Admin pages only.", scope: danger }, "GET", "/api/admin/updates"),
  passThrough({ name: "list_shows", title: "List shows", description: "Every show in the schedule, with how it repeats and who hosts it.", scope: schedule }, "GET", "/api/admin/schedule"),
  passThrough({ name: "save_show", title: "Add or change a show", description: "Saves a show. Times are in the station's time zone. A show may not overlap another. Send every field.", scope: schedule, input: show }, "POST", "/api/admin/schedule/save"),
  passThrough(
    { name: "delete_show", title: "Delete a show", description: "Deletes a whole series, one date of it, or that date and all later ones. Ask the person first.", scope: schedule, destructive: true, input: z.object({ id, scope: z.enum(["all", "one", "later"]), date: date.optional() }).strict() },
    "POST",
    "/api/admin/schedule/delete",
  ),
  passThrough({ name: "list_people", title: "List people", description: "Accounts and their roles.", scope: danger, input: z.object({ role: role.optional(), after: username.optional() }).strict() }, "GET", "/api/admin/users"),
  passThrough({ name: "set_role", title: "Change a role", description: "Makes somebody an admin, a DJ or a listener. Ask the person first.", scope: danger, input: z.object({ username, role }).strict() }, "POST", "/api/admin/users/role"),
  passThrough({ name: "delete_person", title: "Delete an account", description: "Deletes an account for good. Ask the person first.", scope: danger, destructive: true, input: z.object({ username }).strict() }, "POST", "/api/admin/users/delete"),
  passThrough(
    { name: "audit_log", title: "Audit log", description: "Who changed what, newest first.", scope: danger, input: z.object({ from: time, to: time, before: z.string().max(40).optional(), actor: z.string().max(256).optional() }).strict() },
    "GET",
    "/api/admin/audit",
  ),
  passThrough({ name: "usage", title: "Usage and limits", description: "How much of each free or paid allowance is used.", scope: danger }, "GET", "/api/admin/usage"),
  passThrough({ name: "settings_groups", title: "Settings groups", description: "The station's settings groups, with the fields of each and what they may hold.", scope: danger }, "GET", "/api/admin/settings-form"),
  tool({ name: "get_settings", title: "Read settings", description: "The saved values of one settings group.", scope: danger, input: z.object({ group }).strict(), routes: ["GET /api/admin/settings/*", "GET /api/station-settings"] }, (call, args) => route(call, "GET", `/api/admin/settings/${args["group"] as string}`)),
  tool(
    { name: "save_settings", title: "Change settings", description: "Saves one settings group. Read it first and send every field. Ask the person first.", scope: danger, destructive: true, input: z.object({ group, values: z.record(z.string(), z.unknown()) }).strict(), routes: ["PUT /api/admin/settings/*"] },
    (call, args) => {
      // Who may reach the station from outside, how long the record of changes is kept, and what protects songs and
      // backups: changed on screen only.
      if (["http", "module-mcp", "audit", "backups", "trash"].includes(args["group"] as string)) return Promise.resolve(failed("This group is changed in the Admin pages only."));
      return route(call, "PUT", `/api/admin/settings/${args["group"] as string}`, args["values"] as Record<string, unknown>);
    },
  ),
];
