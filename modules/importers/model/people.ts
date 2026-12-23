import { field } from "../../../app/entities/session/json";
import { ok, rowsOf, type Send } from "./api";
import type { Note, PlannedDj, PlannedShow } from "./mapping";

/** DJ accounts and their scheduled times. Passwords are not copied: an admin gives each DJ a reset code. */

export interface PeopleResult {
  readonly accounts: number;
  readonly shows: number;
  readonly notes: readonly Note[];
}

interface Rules {
  readonly passwordMinLength: number;
  readonly passwordMaxLength: number;
}

/** A password nobody is told. The DJ sets their own with a reset code. */
export function unusedPassword(rules: Rules): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const long = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("").repeat(4);
  return long.slice(0, Math.min(rules.passwordMaxLength, Math.max(rules.passwordMinLength, 40)));
}

/** Every DJ and admin here, by username. */
async function peopleByName(send: Send): Promise<ReadonlyMap<string, string>> {
  const found = new Map<string, string>();
  for (const role of ["dj", "admin"]) {
    let after = "";
    do {
      const reply = await send("GET", `/api/admin/users?role=${role}${after === "" ? "" : `&after=${encodeURIComponent(after)}`}`);
      for (const user of rowsOf(reply, "users")) found.set(String(field(user, "username")), String(field(user, "id")));
      const next = field(reply.body, "next");
      after = typeof next === "string" ? next : "";
    } while (after !== "");
  }
  return found;
}

const showKey = (title: unknown, startDate: unknown, startTime: unknown): string => `${String(title)}\n${new Date(`${String(startDate)}T00:00:00Z`).getUTCDay()}\n${String(startTime)}`;

async function addShows(send: Send, shows: readonly PlannedShow[], djId: string, have: Set<string>, notes: Note[]): Promise<number> {
  let added = 0;
  for (const show of shows) {
    const key = showKey(show.title, show.startDate, show.startTime);
    if (have.has(key)) continue;
    const { title, startDate, startTime, durationMinutes, untilDate } = show;
    const shape = { title, startDate, startTime, durationMinutes, untilDate };
    const reply = await send("POST", "/api/admin/schedule/save", { ...shape, description: "", djIds: [djId], repeat: "weekly", skipDates: [] });
    if (ok(reply)) {
      added += 1;
      have.add(key);
    } else {
      notes.push(`Show "${show.title}" at ${show.startTime} from ${show.startDate} was not added${reply.status === 409 ? ": it overlaps another show" : ""}.`);
    }
  }
  return added;
}

export async function bringPeople(send: Send, djs: readonly PlannedDj[]): Promise<PeopleResult> {
  const notes: Note[] = [];
  if (djs.length === 0) return { accounts: 0, shows: 0, notes };
  const rules = field((await send("GET", "/api/auth/rules")).body, "rules") as Rules;
  let people = await peopleByName(send);
  let accounts = 0;
  for (const dj of djs.filter((entry) => !people.has(entry.username))) {
    const reply = await send("POST", "/api/admin/users", { username: dj.username, password: unusedPassword(rules), role: "dj" });
    if (ok(reply)) accounts += 1;
    else notes.push(`No account was made for DJ "${dj.username}". The name may not be allowed here or may belong to a listener.`);
  }
  if (accounts > 0) {
    people = await peopleByName(send);
    notes.push("DJ passwords were not copied. Give each new DJ a reset code under DJs and users.");
  }
  const maxTitle = field(field((await send("GET", "/api/admin/settings/schedule")).body, "settings"), "maxTitleLength");
  const titled = (show: PlannedShow): PlannedShow => (typeof maxTitle === "number" ? { ...show, title: show.title.slice(0, maxTitle).trim() } : show);
  const have = new Set(rowsOf(await send("GET", "/api/admin/schedule"), "shows").map((show) => showKey(field(show, "title"), field(show, "startDate"), field(show, "startTime"))));
  let shows = 0;
  for (const dj of djs) {
    const id = people.get(dj.username);
    if (id !== undefined) shows += await addShows(send, dj.shows.map(titled), id, have, notes);
  }
  return { accounts, shows, notes };
}
