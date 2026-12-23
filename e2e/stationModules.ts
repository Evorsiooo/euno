/**
 * The part of the station stand-in that belongs to the optional modules: their answers, and the screens only they fill.
 * `scripts/remove-modules.mjs` puts an empty one in its place.
 */
import { SONGS } from "./playlistMocks";
import type { Screen } from "./stationMock";

const at = Date.UTC(2026, 11, 18, 20);

export async function moduleAnswers(get: (url: string, body: unknown) => Promise<unknown>): Promise<void> {
  await get("**/api/modules/requests/open", { ok: true, open: true });
  await get("**/api/modules/requests/waiting**", { ok: true, live: false, checkSeconds: 600, items: [{ id: "r1", trackId: "a", ...SONGS[0], atUtcMs: at }] });
  await get("**/api/modules/call-ins/open", { ok: true, open: true, openPollSeconds: 600 });
  await get("**/api/modules/call-ins/desk", { ok: true, live: true, open: true, callers: [{ id: "c1", name: "Mina", status: "waiting", muted: false }], deskPollSeconds: 600 });
  await get("**/api/modules/compliance/public-info", { ok: true, contact: "rights@example.com" });
  await get("**/api/modules/compliance/claims", { ok: true, claims: [] });
  await get("**/api/modules/analytics/report*", { ok: true, days: 7, peak: 52, peakAtUtcMs: at, hours: 1283.5, regions: [{ area: "Europe", offsetHours: 1, hours: 803.2 }] });
  await get("**/api/modules/analytics/now", { ok: true, now: 14, refreshSeconds: 600 });
  await get("**/api/modules/mcp/connections", { ok: true, address: "https://radio.example.com/mcp", connections: [] });
  await get("**/api/modules/mcp/request**", { ok: true, app: "Claude", returnsTo: "ai.example.com", scopes: ["radio:read", "library:write"] });
  await get("**/api/modules/reports/list**", { ok: true, reports: [{ id: "r1", atUtcMs: at, reason: "sound", note: "It crackles", subject: "Night Drive by Band", done: false, muted: false }], next: null });
  await get("**/api/modules/chat/muted", { ok: true, muted: [{ id: "m1", name: "Loud one", atUtcMs: at }] });
  await get("**/api/modules/chat/messages", { ok: true, messages: [{ id: 1, atUtcMs: at, name: "Mina", text: "Hello", staff: false }], pollSeconds: 600, quietPollSeconds: 600, quietAfterLooks: 3, retryMaxSeconds: 600, retrySpreadPercent: 0, cacheSeconds: 0, nameMaxLength: 30, messageMaxLength: 200 });
}

export const MODULE_SCREENS: readonly Screen[] = [
  { path: "/admin/listeners", role: "admin", shows: "It crackles" },
  { path: "/connect-ai?client_id=a&redirect_uri=https%3A%2F%2Fai.example.com%2Fback", role: "admin", shows: "wants to use this station" },
];

export const MODULES_PAGE_SHOWS = "Song requests";

/** Screens that exist only while a module fills them, so they are not looked for without one. */
export const MODULE_ONLY_PATHS: readonly string[] = [];
