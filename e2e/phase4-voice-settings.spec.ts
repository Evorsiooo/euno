import { expect, test, type Page, type Route } from "@playwright/test";
import { openPage, THEMES, WIDTHS } from "./uiHelpers";
import { signedIn } from "./sessionMock";

test.beforeEach(({ page }) => signedIn(page));

/** Phase 4 step 2 (settings screens), part 1: the Voice settings page. The server is answered by the test. */

const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
type Limit = { scope: string; provider: string; metric: string; softLimit: number | null; hardLimit: number | null; enabled: boolean };
type Mock = { voice: Record<string, unknown>; limits: Limit[]; voicePuts: Record<string, unknown>[]; usagePuts: { upsertLimits: Limit[] }[]; failLoad: boolean; voiceStatus: number; usageStatus: number; providers: string[] };
const fresh = (over: Partial<Mock> = {}): Mock => ({
  voice: { autoSwitch: true, pauseListenersWhenExhausted: true, priority: ["cloudflare", "daily", "livekit"], prepareAtPercent: 70, requestTimeoutMs: 10000, joinTtlSeconds: 600 },
  limits: [{ scope: "site", provider: "daily", metric: "voice.minutes", softLimit: 8000, hardLimit: 10000, enabled: true }],
  voicePuts: [], usagePuts: [], failLoad: false, voiceStatus: 200, usageStatus: 200, providers: ["cloudflare", "daily", "livekit"], ...over,
});

async function mockVoice(page: Page, mock: Mock): Promise<void> {
  await page.route("**/api/station-settings", (route) => json(route, 200, { ok: true, settings: {} }));
  await page.route("**/api/admin/connections", (route) => json(route, 200, { ok: true, connections: [] }));
  await page.route("**/api/admin/settings/voice", async (route) => {
    if (route.request().method() === "GET") return mock.failLoad ? json(route, 503, { ok: false }) : json(route, 200, { ok: true, settings: mock.voice });
    mock.voicePuts.push(JSON.parse(route.request().postData() ?? "{}") as Record<string, unknown>);
    if (mock.voiceStatus === 200) mock.voice = mock.voicePuts.at(-1) as Record<string, unknown>;
    return json(route, mock.voiceStatus, { ok: mock.voiceStatus === 200 });
  });
  await page.route("**/api/admin/usage", async (route) => {
    if (route.request().method() === "GET") {
      const rows = mock.providers.map((provider, i) => ({ source: { provider, metric: "voice.minutes", unit: "minutes", window: "month", label: "Voice minutes" }, decision: { used: i * 1200 } }));
      return json(route, 200, { ok: true, overview: { rows }, limits: mock.limits, presets: [] });
    }
    const body = JSON.parse(route.request().postData() ?? "{}") as { upsertLimits: Limit[] };
    mock.usagePuts.push(body);
    if (mock.usageStatus === 200) for (const l of body.upsertLimits) mock.limits = [...mock.limits.filter((x) => x.provider !== l.provider), l];
    return json(route, mock.usageStatus, { ok: mock.usageStatus === 200 });
  });
}
async function open(page: Page, mock: Mock, width = 1280, theme: "light" | "dark" = "light") {
  await mockVoice(page, mock);
  await openPage(page, "/admin/settings/voice", { width, height: 900 }, theme);
}
const saved = (page: Page) => expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();

test.describe("Voice settings page", () => {
  test("shows each provider in order with its usage, and the saved switching values", async ({ page }) => {
    await open(page, fresh());
    const items = page.getByRole("list", { name: "Voice providers" }).getByRole("listitem");
    await expect(items).toHaveCount(3);
    await expect(items.nth(0)).toContainText("1. Cloudflare");
    await expect(items.nth(1)).toContainText("2. Daily");
    // Only Daily carries the note about what it sends from listeners' browsers.
    await expect(items.nth(1)).toContainText("sends Daily an error report");
    await expect(items.nth(0)).not.toContainText("error report");
    await expect(items.nth(1)).toContainText("Used this month: 1,200 minutes (estimated by Euno)");
    await expect(page.getByLabel("Daily allowance (minutes)")).toHaveValue("10000");
    await expect(page.getByLabel("Daily switch point (minutes)")).toHaveValue("8000");
    await expect(page.getByLabel("Cloudflare allowance (minutes)")).toHaveValue("");
    await expect(page.getByLabel("Prepare backup at (percent)")).toHaveValue("70");
    await expect(page.getByRole("switch", { name: "Switch automatically" })).toBeChecked();
  });

  test("saves a new order, a limit and the switches; unshown values go back unchanged", async ({ page }) => {
    const mock = fresh();
    await open(page, mock);
    await page.getByRole("button", { name: "Move Daily up" }).click();
    await page.getByLabel("Cloudflare allowance (minutes)").fill("10000");
    await page.getByLabel("Cloudflare switch point (minutes)").fill("8000");
    await page.getByRole("switch", { name: "Switch automatically" }).click();
    await page.getByLabel("Prepare backup at (percent)").fill("60");
    await page.getByRole("button", { name: "Save changes" }).click();
    await saved(page);
    expect(mock.usagePuts).toEqual([{ upsertLimits: [{ scope: "site", provider: "cloudflare", metric: "voice.minutes", softLimit: 8000, hardLimit: 10000, enabled: true }] }]);
    expect(mock.voicePuts).toEqual([{ ...fresh().voice, autoSwitch: false, prepareAtPercent: 60, priority: ["daily", "cloudflare", "livekit"] }]);
    await expect(page.getByRole("list", { name: "Voice providers" }).getByRole("listitem").first()).toContainText("1. Daily");
  });

  test("moving is by buttons; the first Up and the last Down are off", async ({ page }) => {
    await open(page, fresh());
    await expect(page.getByRole("button", { name: "Move Cloudflare up" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Move LiveKit down" })).toBeDisabled();
  });

  test("a switch point above the allowance and a bad percent block Save and say why", async ({ page }) => {
    const mock = fresh();
    await open(page, mock);
    await page.getByLabel("Daily switch point (minutes)").fill("10001");
    await expect(page.getByText("The switch point cannot be above the allowance.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Save changes" })).toBeDisabled();
    await page.getByLabel("Daily switch point (minutes)").fill("8000");
    await page.getByLabel("Prepare backup at (percent)").fill("101");
    await expect(page.getByText("Enter a number from 1 to 100.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Save changes" })).toBeDisabled();
    expect(mock.voicePuts).toHaveLength(0);
  });

  test("a refused or failed save says so in plain words and keeps what was typed; a failed limit save stops before the group", async ({ page }) => {
    const mock = fresh({ usageStatus: 503 });
    await open(page, mock);
    await page.getByLabel("Daily allowance (minutes)").fill("9000");
    await page.getByLabel("Daily switch point (minutes)").fill("7000");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("alert")).toContainText("Could not save. Try again.");
    await expect(page.getByLabel("Daily allowance (minutes)")).toHaveValue("9000");
    expect(mock.voicePuts).toHaveLength(0);
    mock.usageStatus = 200;
    mock.voiceStatus = 400;
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("alert")).toContainText("Check the details and try again.");
  });

  test("no provider shows the empty state", async ({ page }) => {
    await open(page, fresh({ providers: [], voice: { ...fresh().voice, priority: [] } }));
    await expect(page.getByText("DJs can talk live once a voice service is set up under Voice services, below.")).toBeVisible();
  });

  test("a failed load shows a plain error with Try again, which works", async ({ page }) => {
    const mock = fresh({ failLoad: true });
    await open(page, mock);
    await expect(page.getByRole("alert")).toContainText("Could not load these settings");
    mock.failLoad = false;
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByLabel("Daily allowance (minutes)")).toHaveValue("10000");
  });

  test("closing the page asks only while there are unsaved changes", async ({ page }) => {
    await open(page, fresh());
    const asks = () => page.evaluate(() => { const e = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
    await expect(page.getByLabel("Daily allowance (minutes)")).toBeVisible();
    expect(await asks()).toBe(false);
    await page.getByRole("button", { name: "Move Daily up" }).click();
    expect(await asks()).toBe(true);
    await page.getByRole("button", { name: "Save changes" }).click();
    await saved(page);
    expect(await asks()).toBe(false);
  });

  test("Enter in a field saves", async ({ page }) => {
    await open(page, fresh());
    await page.getByLabel("Prepare backup at (percent)").fill("65");
    await page.keyboard.press("Enter");
    await saved(page);
  });
});

test.describe("Voice settings layout", () => {
  for (const width of WIDTHS) {
    for (const theme of THEMES) {
      test(`no sideways scroll at ${width}px, ${theme}`, async ({ page }) => {
        await open(page, fresh(), width, theme);
        await expect(page.getByLabel("Daily allowance (minutes)")).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      });
    }
  }
});
