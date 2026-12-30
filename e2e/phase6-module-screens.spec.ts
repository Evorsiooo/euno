import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { fresh, goLive, json, mockStudio } from "./liveHelpers";
import { playOne } from "./playOne";
import { answers } from "./stationMock";
import { openPage } from "./uiHelpers";

/**
 * Every place a module draws on, on a phone and on a laptop: the part is there, got its answer and fits.
 * A new slot in a manifest has no entry here until one is written, and the first test says so.
 * The stand-in is in this file, so `scripts/remove-modules.mjs` takes the whole spec out with the modules.
 * A design for the public page (`public.design`) is no box on a screen but the whole page: `public-designs.spec.ts` looks at those.
 */

const SLOTS = readdirSync("modules", { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && entry.name !== "_template")
  .flatMap((entry) => {
    const manifest = readFileSync(path.join("modules", entry.name, "manifest.ts"), "utf8");
    return [...manifest.matchAll(/slotId:\s*"([^"]+)",\s*componentId:\s*"([^"]+)"/g)].map((found) => `${entry.name} ${found[1]} ${found[2]}`);
  })
  .filter((slot) => !slot.includes(" public.design "));

const ALL = ["adaptive-autodj", "analytics", "call-ins", "chat", "compliance", "importers", "lyrics", "mcp", "reactions", "reports", "requests", "webhooks"];
const at = Date.UTC(2026, 11, 18, 20);
const replay = { id: "r1", title: "Friday Night", hostName: "Sam", startedAtUtcMs: at, durationMs: 90_000 };

type Role = "admin" | "dj" | "out";

/** The stand-in station, with what the module parts ask for beyond what every screen needs. */
async function station(page: Page, role: Role): Promise<void> {
  await answers(page, role);
  const get = (url: string, body: unknown) => page.route(url, (route) => json(route, 200, body));
  await get("**/api/modules/lyrics/words**", { ok: true, lines: [{ atMs: 0, text: "The kettle hums a little tune" }] });
  await get("**/api/modules/lyrics/track**", { ok: true, source: "none", lines: [] });
  await get("**/api/modules/reactions/counts**", { ok: true, likes: 12, dislikes: 1 });
  await get("**/api/modules/compliance/track?*", { ok: true, blocked: false, isrc: "", label: "" });
  await get("**/api/modules/compliance/report-info?*", { ok: true, hours: 12.5, sender: { serviceName: "My Radio", contactName: "", streetAddress: "", cityStateZip: "", phone: "", email: "", category: "A" } });
  await get("**/api/modules/importers/keys", { ok: true, keys: [] });
  await get("**/api/modules/webhooks/addresses**", { ok: true, addresses: [], milestones: false });
  await get("**/api/modules/mcp/connections", { ok: true, address: "https://radio.example.com/mcp", connections: [{ id: "c1", app: "Claude", who: "sam", mine: true, createdAtUtcMs: at }] });
  await get("**/api/modules/requests/playlists", { ok: true, playlists: [{ id: "p1", name: "Morning mix", open: false }] });
  await get("**/api/replays/show?**", { ok: true, replay: { ...replay, description: "", allowJumping: true, tracks: [], voice: [] } });
  await get("**/api/admin/install", { ok: true, kind: null, job: null, limits: { pollSeconds: 600 }, ready: null });
  await get("**/api/admin/settings/modules", { ok: true, settings: { enabled: ALL } });
  await page.route("**/api/admin/settings/module-*", (route) => route.fulfill({ status: 404, contentType: "application/json", body: '{"ok":false}' }));
}

async function visit(page: Page, role: Role, address: string, width: number): Promise<void> {
  await station(page, role);
  await openPage(page, address, { width, height: width < 768 ? 800 : 720 }, "light");
}

/** The module's box that holds `proof`. */
const box = (scope: Page | Locator, proof: Locator) => scope.locator(".module-box").filter({ has: proof });

async function nowPlaying(page: Page, width: number, proof: (page: Page) => Locator): Promise<Locator> {
  await visit(page, "out", "/schedule", width);
  page.on("console", (m) => console.log("PAGE", m.text()));
  await playOne(page);
  await page.evaluate(() => {
    for (const type of ["pointerdown", "mousedown", "pointerup", "click"]) addEventListener(type, (e) => console.log(type, (e.target as Element).outerHTML.slice(0, 90), (e as MouseEvent).clientX, (e as MouseEvent).clientY, performance.now().toFixed(0)), true);
  });
  const bar = page.getByRole("region", { name: "Player" });
  await bar.getByRole("button", { name: "Play", exact: true }).click();
  await bar.getByRole("button", { name: "Open now playing" }).click();
  const dialog = page.getByRole("dialog", { name: "Now playing" });
  return box(dialog, proof(page));
}

async function replayPage(page: Page, width: number, button: string): Promise<Locator> {
  await visit(page, "out", "/replays?show=r1", width);
  return box(page, page.getByRole("button", { name: button }));
}

async function libraryTrack(page: Page, width: number, proof: (page: Page) => Locator): Promise<Locator> {
  await visit(page, "admin", "/admin/library", width);
  await page.getByRole("button", { name: "Edit Morning" }).click();
  return box(page, proof(page));
}

async function modulesPage(page: Page, width: number, module: string, proof: (page: Page) => Locator): Promise<Locator> {
  await visit(page, "admin", "/admin/settings/modules", width);
  await page.getByText(`${module} settings`, { exact: true }).click();
  return box(page, proof(page));
}

async function listeners(page: Page, width: number, proof: (page: Page) => Locator): Promise<Locator> {
  await visit(page, "admin", "/admin/listeners", width);
  return box(page, proof(page));
}

async function home(page: Page, width: number, proof: (page: Page) => Locator): Promise<Locator> {
  await visit(page, "out", "/", width);
  return box(page, proof(page));
}

/** Where each part is, by module, slot and component: how to get there and what shows it has drawn. */
const WHERE: Record<string, (page: Page, width: number) => Promise<Locator>> = {
  "analytics admin.listeners report": (page, width) => listeners(page, width, (p) => p.getByText("Europe")),
  "call-ins station.homeBlock caller": (page, width) => home(page, width, (p) => p.getByRole("button", { name: "Call", exact: true })),
  "chat station.homeBlock listener": (page, width) => home(page, width, (p) => p.getByRole("button", { name: "Send" })),
  "chat admin.listeners muted": (page, width) => listeners(page, width, (p) => p.getByRole("button", { name: "Unmute Loud one" })),
  "compliance library.track rights": (page, width) => libraryTrack(page, width, (p) => p.getByRole("button", { name: "Take off the air" })),
  "compliance admin.listeners claims": (page, width) => listeners(page, width, (p) => p.getByRole("button", { name: "Record a complaint" })),
  "compliance station.homeBlock contact": (page, width) => home(page, width, (p) => p.getByText("rights@example.com")),
  "compliance admin.tab reports": (page, width) => modulesPage(page, width, "Legal", (p) => p.getByRole("button", { name: "Download report" })),
  "importers admin.tab move": (page, width) => modulesPage(page, width, "Import", (p) => p.getByRole("button", { name: "Start moving" })),
  "importers admin.tab keys": (page, width) => modulesPage(page, width, "Import", (p) => p.getByRole("button", { name: "Make key" })),
  "lyrics player.belowControls words": (page, width) => nowPlaying(page, width, (p) => p.getByRole("list", { name: "Words of this song" })),
  "lyrics library.track track": (page, width) => libraryTrack(page, width, (p) => p.getByText("No lyrics yet.")),
  "mcp admin.tab connections": (page, width) => modulesPage(page, width, "AI control", (p) => p.getByRole("button", { name: "Disconnect" })),
  "mcp account.settings mine": async (page, width) => {
    await visit(page, "dj", "/studio", width);
    if (width < 768) await page.getByRole("button", { name: "Open menu" }).click();
    await page.getByRole("button", { name: "Your settings" }).filter({ visible: true }).click();
    return box(page, page.getByRole("button", { name: "Disconnect" }));
  },
  "mcp connect.screen connect": async (page, width) => {
    await visit(page, "admin", "/connect-ai?client_id=a&redirect_uri=https%3A%2F%2Fai.example.com%2Fback", width);
    return box(page, page.getByRole("button", { name: "Allow" }));
  },
  "reactions player.belowControls vote": (page, width) => nowPlaying(page, width, (p) => p.getByRole("button", { name: "Like", exact: true })),
  "reactions replay.details vote": (page, width) => replayPage(page, width, "Like"),
  "reactions library.track counts": (page, width) => libraryTrack(page, width, (p) => p.getByText("12 likes, 1 dislike")),
  "reports player.belowControls report": (page, width) => nowPlaying(page, width, (p) => p.getByRole("button", { name: "Report a problem" })),
  "reports replay.details report": (page, width) => replayPage(page, width, "Report a problem"),
  "reports admin.listeners list": (page, width) => listeners(page, width, (p) => p.getByRole("button", { name: "Mark done" })),
  "requests station.homeBlock ask": (page, width) => home(page, width, (p) => p.getByRole("button", { name: "Request a song" })),
  "requests admin.tab playlists": (page, width) => modulesPage(page, width, "Song requests", (p) => p.getByRole("checkbox", { name: "Morning mix" })),
  "webhooks admin.tab hooks": (page, width) => modulesPage(page, width, "Webhooks", (p) => p.getByRole("button", { name: "Add address" })),
};

/** The Studio's parts, seen during a show in both ways of running it. */
const LIVE: Record<string, (page: Page) => Locator> = {
  "call-ins studio.onair desk": (page) => page.getByRole("button", { name: "Put on air: Mina" }),
  "chat studio.panel studio": (page) => page.getByRole("textbox", { name: "Message" }),
  "requests studio.panel waiting": (page) => page.getByRole("button", { name: "Add to queue" }),
};

/** Scrolled to, the part is on screen, nothing in it sticks out sideways and the page does not scroll sideways. */
async function fits(page: Page, part: Locator): Promise<void> {
  await expect(part).toHaveCount(1);
  await part.scrollIntoViewIfNeeded();
  await expect(part).toBeVisible();
  await expect(page.getByText(/could not load/i)).toHaveCount(0);
  const out = await part.evaluate((node) => {
    const limit = Math.min(node.getBoundingClientRect().right, document.documentElement.clientWidth) + 1;
    const scrolls = (element: Element) => {
      for (let at = element.parentElement; at !== null && at !== node; at = at.parentElement) if (getComputedStyle(at).overflowX !== "visible") return true;
      return false;
    };
    return [...node.querySelectorAll("button, input, select, textarea, a, p, h2, h3, label")]
      .filter((element) => !scrolls(element) && element.getBoundingClientRect().width > 1 && element.getBoundingClientRect().right > limit)
      .map((element) => `${element.tagName} ${(element.textContent ?? "").slice(0, 30)}`);
  });
  expect(out).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

test("every place a module draws on is looked at here", () => {
  // Nothing the pattern above skipped, such as an entry written with its keys in another order.
  const written = readdirSync("modules").filter((name) => name !== "_template" && !name.includes("."));
  const declared = written.map((name) => readFileSync(path.join("modules", name, "manifest.ts"), "utf8").match(/slotId(?!: "public\.design")/g)?.length ?? 0);
  expect(SLOTS).toHaveLength(declared.reduce((sum, count) => sum + count, 0));
  expect(Object.keys({ ...WHERE, ...LIVE }).sort()).toEqual([...SLOTS].sort());
});

for (const width of [375, 1280]) {
  for (const [name, go] of Object.entries(WHERE)) {
    test(`${name} fits at ${width}px`, async ({ page }) => {
      await fits(page, await go(page, width));
    });
  }

  for (const mode of ["Simple", "DJ desk"]) {
    for (const [name, proof] of Object.entries(LIVE)) {
      test(`${name} fits in ${mode} at ${width}px`, async ({ page }) => {
        await station(page, "dj");
        await mockStudio(page, fresh());
        await page.route("**/api/station-settings", (route) => json(route, 200, { ok: true, settings: { modules: { enabled: ALL } } }));
        await openPage(page, "/studio", { width, height: width < 768 ? 800 : 720 }, "light");
        await goLive(page);
        if (mode === "DJ desk") await page.getByRole("button", { name: "DJ desk" }).click();
        await fits(page, box(page, proof(page)));
        await proof(page).scrollIntoViewIfNeeded();
        await expect(proof(page)).toBeInViewport();
      });
    }
  }
}

async function onAirAtLaptop(page: Page, enabled: readonly string[]): Promise<void> {
  await mockStudio(page, fresh());
  await page.route("**/api/station-settings", (route) => json(route, 200, { ok: true, settings: { modules: { enabled } } }));
  await openPage(page, "/studio", { width: 1280, height: 720 }, "light");
  await goLive(page);
}

test("the Simple view shows chat's message box on a laptop, with Calls clear of the warning line", async ({ page }) => {
  await station(page, "dj");
  await onAirAtLaptop(page, ALL);
  await expect(page.getByRole("button", { name: "Delete message from Mina" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add to queue" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Put on air: Mina" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Message" })).toBeInViewport({ ratio: 0.99 });
  const line = (await page.locator(".live-alert").boundingBox())!;
  const heading = (await page.getByRole("heading", { name: "Calls" }).boundingBox())!;
  expect(heading.y - (line.y + line.height)).toBeGreaterThanOrEqual(12);
});

/* A quiet request list draws nothing, so it must not take a column from the music. */
test("a part with nothing to show takes no column", async ({ page }) => {
  await station(page, "dj");
  await page.route("**/api/modules/requests/waiting**", (route) => json(route, 200, { ok: true, live: true, checkSeconds: 600, items: [] }));
  await onAirAtLaptop(page, ["requests"]);
  await expect(page.locator("[data-module-empty]")).toHaveCount(1);
  await expect(page.locator(".live-panels")).toBeHidden();
  await page.getByRole("button", { name: "DJ desk" }).click();
  await expect(page.locator(".live-panels")).toBeHidden();
  expect((await page.locator(".live-main").boundingBox())!.width).toBe(1280);
});

/* A laptop's desk has its parts beside it, so the chat and its message box are on screen together. */
test("the DJ desk shows the chat and its message box together on a laptop", async ({ page }) => {
  await station(page, "dj");
  await onAirAtLaptop(page, ALL);
  await page.getByRole("button", { name: "DJ desk" }).click();
  await expect(page.getByRole("button", { name: "Delete message from Mina" })).toBeVisible();
  const chat = page.locator(".module-box").filter({ has: page.getByRole("textbox", { name: "Message" }) });
  await expect(chat).toBeInViewport({ ratio: 0.99 });
});
