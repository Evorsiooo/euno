import { expect, type Page, type Route } from "@playwright/test";
import { z } from "zod";
import { SETTINGS_GROUPS, SETTINGS_GROUP_KEYS } from "../platform/settings";
import { tracks } from "./libraryMocks";
import { SONGS } from "./playlistMocks";
import { openPage, type Theme } from "./uiHelpers";

/**
 * A stand-in station with something on every screen, for the checks that walk all of them (accessibility and visual
 * stability). Each screen names a piece of text that shows it has its data, so an error page does not pass as the screen.
 */

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
const at = Date.UTC(2026, 11, 18, 20);
const uuid = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const groups = SETTINGS_GROUP_KEYS.map((key) => ({ key, fields: z.toJSONSchema(SETTINGS_GROUPS[key].schema as z.ZodType<unknown>, { unrepresentable: "any" }).properties, defaults: SETTINGS_GROUPS[key].defaults }));

const MODULES = ["analytics", "call-ins", "chat", "compliance", "importers", "lyrics", "mcp", "reactions", "reports", "requests", "webhooks", "adaptive-autodj"];
const replay = { id: "r1", title: "Friday Night", hostName: "Sam", startedAtUtcMs: at, durationMs: 90_000 };

/** Addresses asked for that the stand-in has no answer to. A test prints them when a screen shows an error. */
const refused: string[] = [];

async function answers(page: Page, role: "admin" | "dj" | "out"): Promise<void> {
  // Anything not named below is refused plainly, so no screen waits for ever.
  await page.route("**/api/**", (route) => {
    refused.push(new URL(route.request().url()).pathname);
    return json(route, { ok: false }, 503);
  });
  const get = (url: string, body: unknown) => page.route(url, (route) => json(route, body));
  await page.route("**/api/auth/session", (route) => (role === "out" ? json(route, { ok: false }, 401) : json(route, { ok: true, user: { username: "sam", role } })));
  await get("**/api/modules/requests/open", { ok: true, open: true });
  await get("**/api/modules/requests/waiting**", { ok: true, live: false, checkSeconds: 600, items: [{ id: "r1", trackId: "a", ...SONGS[0], atUtcMs: at }] });
  await get("**/api/modules/call-ins/open", { ok: true, open: true, openPollSeconds: 600 });
  await get("**/api/modules/call-ins/desk", { ok: true, live: true, open: true, callers: [{ id: "c1", name: "Mina", status: "waiting", muted: false }], deskPollSeconds: 600 });
  await get("**/api/modules/compliance/public-info", { ok: true, contact: "rights@example.com" });
  await get("**/api/modules/compliance/claims", { ok: true, claims: [] });
  await get("**/api/modules/analytics/report*", { ok: true, days: 7, peak: 52, peakAtUtcMs: at, hours: 1283.5, regions: [{ area: "Europe", offsetHours: 1, hours: 803.2 }] });
  await get("**/api/modules/analytics/now", { ok: true, now: 14, refreshSeconds: 600 });
  await get("**/api/modules/mcp/connections", { ok: true, address: "https://radio.example.com/mcp", connections: [] });
  await get("**/api/studio/voice/state", { ok: true, available: false });
  await get("**/api/admin/on-air", { ok: true, hostName: null });
  await get("**/api/admin/updates", { ok: true, current: "0.1.0", guideUrl: "https://example.com/update", status: "off", update: null });
  await get("**/api/admin/audit**", { ok: true, entries: [{ atUtcMs: at, actor: "sam", actorKind: "user", action: "account.create", target: "anna" }], next: null });
  await get("**/api/auth/rules", { ok: true, rules: { usernameMinLength: 3, usernameMaxLength: 30, passwordMinLength: 10, passwordMaxLength: 100 }, external: null });
  await get("**/api/station-settings", { ok: true, settings: { station: { name: "Night Radio" }, modules: { enabled: MODULES }, homepage: { blocks: [], links: [] } } });
  await get("**/api/setup/status", { ok: true, needed: true });
  await get("**/api/now-playing**", { ok: true, nowPlaying: { mode: "auto_dj", voiceLive: false, track: { title: "Slow Morning", artist: "Band" } } });
  await get("**/api/timeline*", { ok: true, serverTimeUtcMs: at, items: [], tracks: {} });
  const soon = Date.now() + 2 * 86_400_000;
  const show = { showId: "s1", title: "Friday Night", description: "", hosts: ["Sam"], startUtcMs: soon, endUtcMs: soon + 3_600_000 };
  await get("**/api/schedule", { ok: true, serverTimeUtcMs: Date.now(), toUtcMs: soon + 12 * 86_400_000, timeZone: "UTC", shows: [show] });
  await get("**/api/history/recent*", { ok: true, entries: [{ startedAtUtcMs: at, title: "Night Drive", artist: "Band" }] });
  await get("**/api/replays", { ok: true, replays: [replay], next: null });
  await get("**/api/replays?**", { ok: true, replays: [replay], next: null });
  await get("**/api/studio/sync**", { ok: true, live: false });
  await get("**/api/studio/replays?**", { ok: true, replays: [{ ...replay, published: false }], next: null });
  await get("**/api/admin/setup", { ok: true, items: [{ id: "admin", done: true }] });
  await get("**/api/admin/usage", { ok: true, overview: { rows: [], settings: {} }, limits: [], presets: [] });
  await get("**/api/admin/storage", { ok: true, targets: [{ id: "a", provider: "r2", name: null, usable: true, enabled: true, usedBytes: 10, softCapBytes: 100 }] });
  await get("**/api/admin/settings-form", { ok: true, groups });
  await page.route("**/api/admin/settings/*", (route) => {
    const key = new URL(route.request().url()).pathname.split("/").pop() as keyof typeof SETTINGS_GROUPS;
    return json(route, { ok: true, settings: SETTINGS_GROUPS[key]?.defaults ?? {} });
  });
  await get("**/api/admin/library**", { ok: true, tracks: tracks(), next: null });
  await get("**/api/admin/playlists/tracks**", { ok: true, tracks: SONGS.map((s, position) => ({ ...s, album: "", position })), next: null });
  await get("**/api/admin/playlists", { ok: true, playlists: [{ id: uuid(50), name: "Morning mix", mode: "general", interval: null, weight: 1, jingleMode: false, enabled: true, trackCount: SONGS.length, totalDurationMs: 600_000, hours: null }], limits: { maxPlaylists: 200, maxNameLength: 100, maxOncePerSongs: 100, maxOncePerMinutes: 1440, maxWeight: 100, maxTracksPerChange: 50, maxTracksPerPlaylist: 5000, trackPageSize: 50, maxPlayWindows: 10 } });
  const weekly = { id: "s1", title: "Friday Night", description: "", djs: [{ id: uuid(2), username: "sam" }], startDate: "2026-01-02", startTime: "20:00", durationMinutes: 60, repeat: "weekly", untilDate: null, skipDates: [], playlistId: null };
  await get("**/api/admin/schedule**", { ok: true, timeZone: "UTC", shows: [weekly] });
  await get("**/api/modules/mcp/request**", { ok: true, app: "Claude", returnsTo: "ai.example.com", scopes: ["radio:read", "library:write"] });
  await get("**/api/admin/users**", { ok: true, users: [{ id: uuid(2), username: "anna", role: "dj", createdAtUtcMs: at, you: false }], next: null });
  await get("**/api/admin/history*", { ok: true, entries: [{ startedAtUtcMs: at, title: "Night Drive", artist: "Band", isJingle: false, djName: null }], next: null });
  await get("**/api/modules/reports/list**", { ok: true, reports: [{ id: "r1", atUtcMs: at, reason: "sound", note: "It crackles", subject: "Night Drive by Band", done: false, muted: false }], next: null });
  await get("**/api/modules/chat/muted", { ok: true, muted: [{ id: "m1", name: "Loud one", atUtcMs: at }] });
  await get("**/api/modules/chat/messages", { ok: true, messages: [{ id: 1, atUtcMs: at, name: "Mina", text: "Hello", staff: false }], pollSeconds: 600, quietPollSeconds: 600, quietAfterLooks: 3, retryMaxSeconds: 600, retrySpreadPercent: 0, cacheSeconds: 0, nameMaxLength: 30, messageMaxLength: 200 });
}

export type Screen = { readonly path: string; readonly role: "admin" | "dj" | "out"; readonly shows: string | RegExp; readonly microphone?: boolean };
const admin = (path: string, shows: string | RegExp): Screen => ({ path, role: "admin", shows });
const open = (path: string, shows: string | RegExp): Screen => ({ path, role: "out", shows });

export const SCREENS: readonly Screen[] = [
  open("/", "Night Drive"),
  open("/schedule", "Friday Night"),
  open("/replays", "Friday Night"),
  open("/sign-in", "Sign in"),
  open("/sign-in/reset", "Use a reset code"),
  open("/setup", "Set up"),
  open("/embed", "Slow Morning"),
  open("/no-such-page", "Page not found"),
  open("/sign-in/sso#token=abc", "You were sent here to sign in."),
  admin("/connect-ai?client_id=a&redirect_uri=https%3A%2F%2Fai.example.com%2Fback", "wants to use this station"),
  { path: "/studio", role: "dj", shows: "OFF AIR" },
  { path: "/studio/audio-check", role: "dj", shows: "Level", microphone: true },
  { path: "/studio/replays", role: "dj", shows: "Friday Night" },
  admin("/admin", "Recently played"),
  admin("/admin/library", tracks()[0]!.title),
  admin("/admin/playlists", "Morning mix"),
  admin("/admin/schedule", "Friday Night"),
  admin("/admin/users", "anna"),
  admin("/admin/listeners", "It crackles"),
  admin("/admin/history", "Night Drive"),
  admin("/admin/settings/station", "Station"),
  admin("/admin/settings/appearance", "Appearance"),
  admin("/admin/settings/homepage", "Homepage"),
  admin("/admin/settings/storage", "Storage"),
  admin("/admin/settings/voice", "Voice"),
  admin("/admin/settings/studio-defaults", "Number of jingle pads"),
  admin("/admin/settings/limits", "Limits and usage"),
  admin("/admin/settings/rotation", "Rotation"),
  admin("/admin/settings/advanced", "Crossfades"),
  admin("/admin/settings/audit-log", "Audit log"),
  admin("/admin/settings/updates", "Updates"),
  admin("/admin/settings/modules", "Song requests"),
];

/** A silent microphone, so the audio check is looked at as it is when it works. */
const fakeMicrophone = (page: Page) =>
  page.addInitScript(() => {
    const track = () => ({ enabled: true, kind: "audio", stop: () => {}, clone: track, addEventListener: () => {}, getSettings: () => ({ deviceId: "desk" }) });
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        enumerateDevices: () => Promise.resolve([{ kind: "audioinput", deviceId: "desk", label: "Desk microphone" }]),
        getUserMedia: () => Promise.resolve({ getAudioTracks: () => [track()], getTracks: () => [track()] }),
        addEventListener: () => {},
        removeEventListener: () => {},
      },
    });
  });

export async function show(page: Page, screen: Screen, width: number, theme: Theme, reducedMotion = false): Promise<void> {
  refused.length = 0;
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await answers(page, screen.role);
  if (screen.microphone === true) await fakeMicrophone(page);
  await openPage(page, screen.path, { width, height: 800 }, theme, reducedMotion);
  await expect(page.locator("#root").getByText(screen.shows).locator("visible=true").first()).toBeVisible();
  await page.waitForLoadState("networkidle");
  // Every part of the screen got its answer; otherwise the check would be looking at an error message.
  await expect(page.getByText(/could not load/i), `no answer for ${refused.join(", ")}`).toHaveCount(0);
}
