import { expect, test, type Page, type Route } from "@playwright/test";
import { openPage, THEMES, WIDTHS } from "./uiHelpers";
import { signedIn } from "./sessionMock";

test.beforeEach(({ page }) => signedIn(page));

/** Phase 4 step 5: the Admin "Updates" page and the Overview notice. The server is answered by the test. */

const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

const GUIDE = "https://github.com/Evorsiooo/euno/blob/main/docs/sync-your-repo.md";
const RELEASE = {
  version: "0.2.0",
  name: "Spring release",
  url: "https://github.com/Evorsiooo/euno/releases/tag/v0.2.0",
  notes: "## What changed\n\n- **Faster** uploads\n- Fixes, see [the list](https://example.com/list)\n\nThank you.",
};

type Status = { status: "off" | "unknown" | "ok"; update: typeof RELEASE | null };
type Mock = { check: Status; group: Record<string, unknown>; puts: Record<string, unknown>[]; checkStatus: number };
const fresh = (over: Partial<Mock> = {}): Mock => ({
  check: { status: "ok", update: RELEASE },
  group: { checkEnabled: true, repository: "Evorsiooo/euno", cacheSeconds: 21600 },
  puts: [],
  checkStatus: 200,
  ...over,
});

async function mockUpdates(page: Page, mock: Mock): Promise<void> {
  await page.route("**/api/station-settings", (route) => json(route, 200, { ok: true, settings: {} }));
  await page.route("**/api/admin/setup", (route) => json(route, 200, { ok: true, items: [{ id: "admin", done: true }, { id: "limits", done: false }] }));
  await page.route("**/api/admin/updates", (route) =>
    mock.checkStatus === 200 ? json(route, 200, { ok: true, current: "0.1.0", guideUrl: GUIDE, ...mock.check }) : json(route, mock.checkStatus, { ok: false }),
  );
  await page.route("**/api/admin/settings/updates", async (route) => {
    if (route.request().method() === "GET") return json(route, 200, { ok: true, settings: mock.group });
    mock.puts.push(JSON.parse(route.request().postData() ?? "{}") as Record<string, unknown>);
    mock.group = mock.puts.at(-1) as Record<string, unknown>;
    if (mock.group.checkEnabled === false) mock.check = { status: "off", update: null };
    return json(route, 200, { ok: true });
  });
}

async function open(page: Page, mock: Mock, path = "/admin/settings/updates", width = 1280, theme: "light" | "dark" = "light") {
  await mockUpdates(page, mock);
  await openPage(page, path, { width, height: 900 }, theme);
}

test.describe("Updates page", () => {
  test("shows the version, the newer release, its notes and both links", async ({ page }) => {
    await open(page, fresh());
    await expect(page.getByText("You are running version 0.1.0.")).toBeVisible();
    await expect(page.getByText("Version 0.2.0 is out. Your site does not update itself.")).toBeVisible();
    await expect(page.getByRole("listitem").filter({ hasText: "Faster uploads" })).toBeVisible();
    await expect(page.getByRole("link", { name: "the list" })).toHaveAttribute("href", "https://example.com/list");
    await expect(page.getByRole("link", { name: "View the release" })).toHaveAttribute("href", RELEASE.url);
    await expect(page.getByRole("link", { name: "How to update your site" })).toHaveAttribute("href", GUIDE);
  });

  test("HTML and unsafe links in the notes show as text and never run", async ({ page }) => {
    const notes = '<img src=x onerror="window.hacked=1"><script>window.hacked=1</script> [bad](javascript:window.hacked=1)';
    await open(page, fresh({ check: { status: "ok", update: { ...RELEASE, notes } } }));
    await expect(page.getByText(notes)).toBeVisible();
    await expect(page.getByRole("link", { name: "bad" })).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { hacked?: number }).hacked)).toBeUndefined();
  });

  test("says when there is nothing newer, and when the check could not be made", async ({ page }) => {
    const mock = fresh({ check: { status: "ok", update: null } });
    await open(page, mock);
    await expect(page.getByText("No newer release was found.")).toBeVisible();
    mock.check = { status: "unknown", update: null };
    await page.reload();
    await expect(page.getByText("Could not check for updates right now.")).toBeVisible();
    mock.checkStatus = 503;
    await page.reload();
    await expect(page.getByText("Could not check for updates right now.")).toBeVisible();
  });

  test("switching the check off saves the other values unchanged and says it is off", async ({ page }) => {
    const mock = fresh();
    await open(page, mock);
    await page.getByRole("switch", { name: "Check for updates" }).click();
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
    expect(mock.puts).toEqual([{ ...fresh().group, checkEnabled: false }]);
    await expect(page.getByText("Update checks are off.")).toBeVisible();
  });
});

test.describe("Overview notice", () => {
  test("shows a newer release and opens the Updates page", async ({ page }) => {
    await open(page, fresh(), "/admin");
    await expect(page.getByText("Version 0.2.0 is out.")).toBeVisible();
    await page.getByRole("link", { name: "See what changed" }).click();
    await expect(page).toHaveURL(/\/admin\/settings\/updates$/);
    await expect(page.getByText("You are running version 0.1.0.")).toBeVisible();
  });

  for (const [name, mock] of [
    ["nothing newer", { check: { status: "ok" as const, update: null } }],
    ["a failed check", { checkStatus: 503 }],
    ["checks off", { check: { status: "off" as const, update: null } }],
  ] as const) {
    test(`shows nothing for ${name}`, async ({ page }) => {
      const answered = page.waitForResponse("**/api/admin/updates");
      await open(page, fresh(mock), "/admin");
      await answered;
      await expect(page.getByText("Update available")).toHaveCount(0);
    });
  }
});

test.describe("Updates layout", () => {
  const notes = `${RELEASE.notes}\n\n- ${"a".repeat(200)}\n\nhttps://example.com/${"b".repeat(150)}`;
  for (const width of WIDTHS) {
    for (const theme of THEMES) {
      test(`no sideways scroll at ${width}px, ${theme}`, async ({ page }) => {
        await open(page, fresh({ check: { status: "ok", update: { ...RELEASE, notes } } }), "/admin/settings/updates", width, theme);
        await expect(page.getByRole("link", { name: "View the release" })).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      });
    }
  }
});
