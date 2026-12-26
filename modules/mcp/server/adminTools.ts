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

export const adminTools: readonly Tool[] = [
  passThrough({ name: "list_shows", title: "List shows", description: "Every show in the schedule, with how it repeats and who hosts it.", scope: schedule }, "GET", "/api/admin/schedule"),
  passThrough({ name: "save_show", title: "Add or change a show", description: "Saves a show. Times are in the station's time zone. A show may not overlap another. Send every field.", scope: schedule, input: show }, "POST", "/api/admin/schedule/save"),
  passThrough(
    { name: "delete_show", title: "Delete a show", description: "Deletes a whole series, one date of it, or that date and all later ones. Ask the person first.", scope: schedule, input: z.object({ id, scope: z.enum(["all", "one", "later"]), date: date.optional() }).strict() },
    "POST",
    "/api/admin/schedule/delete",
  ),
  passThrough({ name: "list_people", title: "List people", description: "Accounts and their roles.", scope: danger, input: z.object({ role: role.optional(), after: username.optional() }).strict() }, "GET", "/api/admin/users"),
  passThrough({ name: "set_role", title: "Change a role", description: "Makes somebody an admin, a DJ or a listener. Ask the person first.", scope: danger, input: z.object({ username, role }).strict() }, "POST", "/api/admin/users/role"),
  passThrough({ name: "delete_person", title: "Delete an account", description: "Deletes an account for good. Ask the person first.", scope: danger, input: z.object({ username }).strict() }, "POST", "/api/admin/users/delete"),
  passThrough(
    { name: "audit_log", title: "Audit log", description: "Who changed what, newest first.", scope: danger, input: z.object({ from: time, to: time, before: z.string().max(40).optional(), actor: z.string().max(256).optional() }).strict() },
    "GET",
    "/api/admin/audit",
  ),
  passThrough({ name: "usage", title: "Usage and limits", description: "How much of each free or paid allowance is used.", scope: danger }, "GET", "/api/admin/usage"),
  passThrough({ name: "settings_groups", title: "Settings groups", description: "The station's settings groups, with the fields of each and what they may hold.", scope: danger }, "GET", "/api/admin/settings-form"),
  tool({ name: "get_settings", title: "Read settings", description: "The saved values of one settings group.", scope: danger, input: z.object({ group }).strict() }, (call, args) => route(call, "GET", `/api/admin/settings/${args["group"] as string}`)),
  tool(
    { name: "save_settings", title: "Change settings", description: "Saves one settings group. Read it first and send every field. Ask the person first.", scope: danger, input: z.object({ group, values: z.record(z.string(), z.unknown()) }).strict() },
    (call, args) => {
      // Who may reach the station from outside, how long the record of changes is kept, and what protects songs and
      // backups: changed on screen only.
      if (["http", "module-mcp", "audit", "backups", "trash"].includes(args["group"] as string)) return Promise.resolve(failed("This group is changed in the Admin pages only."));
      return route(call, "PUT", `/api/admin/settings/${args["group"] as string}`, args["values"] as Record<string, unknown>);
    },
  ),
];
