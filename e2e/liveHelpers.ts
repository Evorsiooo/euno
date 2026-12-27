import { expect, type Page, type Route } from "@playwright/test";
import { openPage } from "./uiHelpers";
import { silentWav } from "./silentWav";

/** The stand-in Studio server and microphone that the Live page's tests share. */

export const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

export type Mock = { role: "admin" | "dj"; heldBy: string | null; live: boolean; renewStatus: number; commands: string[]; releases: unknown[]; /** Nothing queued and no jingles in the Library. */ bare?: boolean };
export const fresh = (over: Partial<Mock> = {}): Mock => ({ role: "dj", heldBy: null, live: false, renewStatus: 200, commands: [], releases: [], ...over });
const HELD = { ok: true, lease: { epoch: 1 }, ttlSeconds: 4 };

/** A stand-in microphone: the browsers under test have none. `mic=no` in the address refuses it. */
async function fakeMicrophone(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const track = () => ({ enabled: true, kind: "audio", stop: () => {}, clone: track, addEventListener: () => {}, getSettings: () => ({ deviceId: "desk" }) });
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        enumerateDevices: () =>
          Promise.resolve([
            { kind: "audioinput", deviceId: "desk", label: "Desk microphone" },
            { kind: "audioinput", deviceId: "line", label: "Line in" },
          ]),
        getUserMedia: (constraints: unknown) => {
          window.localStorage.setItem("asked-mic", JSON.stringify(constraints));
          if (window.localStorage.getItem("no-mic") !== null) return Promise.reject(new DOMException("", "NotAllowedError"));
          // As Chromium does: only an `exact` input is honoured, anything softer opens the default one.
          const wanted = (constraints as { audio: { deviceId?: { exact?: string } } }).audio.deviceId?.exact ?? "desk";
          const opened = { ...track(), getSettings: () => ({ deviceId: wanted }) };
          return Promise.resolve({ getAudioTracks: () => [opened] });
        },
      },
    });
  });
}

export async function mockStudio(page: Page, mock: Mock): Promise<void> {
  await fakeMicrophone(page);
  // Voice is left unanswered here, as on a station with no provider: the show goes on without it.
  await page.route("**/api/studio/voice/**", (route) => json(route, 503, { ok: false }));
  await page.route("**/api/station-settings", (route) => json(route, 200, { ok: true, settings: {} }));
  await page.route("**/api/auth/session", (route) => json(route, 200, { ok: true, user: { username: "sam", role: mock.role } }));
  await page.route("**/api/studio/sync?**", (route) => json(route, 200, mock.live ? { ok: true, live: true, sessionId: "show-1" } : { ok: true, live: false }));
  await page.route("**/api/studio/lease/acquire", (route) =>
    mock.heldBy === null ? json(route, 200, HELD) : json(route, 409, { ok: false, ...(mock.role === "admin" ? { holderName: mock.heldBy } : {}) }),
  );
  await page.route("**/api/studio/lease/renew", (route) => json(route, mock.renewStatus, mock.renewStatus === 200 ? HELD : { ok: false }));
  await page.route("**/api/studio/lease/release", (route) => {
    const body = JSON.parse(route.request().postData() ?? "{}") as { force?: boolean };
    mock.releases.push(body);
    if (body.force === true) mock.heldBy = null;
    return json(route, 200, { ok: true });
  });
  await page.route("**/api/studio/queue?**", (route) => {
    const item = (itemId: string, title: string, startsIn: number, changeable: boolean) =>
      ({ itemId, title, artist: "Band", startUtcMs: Date.now() + startsIn, durationMs: 200_000, introEndsInMs: null, outroStartsInMs: null, changeable });
    const items = [item("a", "On now", -20_000, false), item("b", "First up", 180_000, true), item("c", "Second up", 380_000, true)];
    return json(route, 200, { ok: true, serverTimeUtcMs: Date.now(), paused: mock.commands.at(-1) === "autodj.pause", items: mock.bare === true ? items.slice(0, 1) : items });
  });
  await page.route("**/api/studio/tracks?**", (route) => {
    const jingles = [{ id: "j1", title: "Station ident", artist: "", url: "/jingle.wav" }, { id: "j2", title: "Weather", artist: "", url: "/jingle.wav" }];
    return json(route, 200, { ok: true, tracks: route.request().url().includes("jingle=yes") ? (mock.bare === true ? [] : jingles) : [{ id: "t9", title: "Found song", artist: "Singer", durationMs: 60_000, url: "/song.wav" }], next: null });
  });
  await page.route("**/jingle.wav", (route) => route.fulfill({ status: 200, contentType: "audio/wav", body: silentWav(2) }));
  await page.route("**/song.wav", (route) => route.fulfill({ status: 200, contentType: "audio/wav", body: silentWav(60) }));
  await page.route("**/api/studio/command", (route) => {
    const type = (JSON.parse(route.request().postData() ?? "{}") as { command: { type: string } }).command.type;
    mock.commands.push(type);
    mock.live = type !== "broadcast.end";
    return json(route, 200, { ok: true, seq: mock.commands.length, sessionId: "show-1" });
  });
}

export async function open(page: Page, mock: Mock, width = 1280, theme: "light" | "dark" = "light") {
  await mockStudio(page, mock);
  await openPage(page, "/studio", { width, height: 800 }, theme);
}

/** ON AIR is in the Live page's own page bar, and in the On air bar on every other page. */
export const onAir = (page: Page) => page.locator("[data-onair], [data-testid=live-status]");

export async function goLive(page: Page) {
  await page.getByRole("button", { name: "Go live" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Go live" }).click();
  await expect(onAir(page)).toBeVisible();
}
