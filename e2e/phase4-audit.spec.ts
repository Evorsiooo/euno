import { expect, test, type Page, type Route } from "@playwright/test";
import { openPage, THEMES, WIDTHS } from "./uiHelpers";
import { signedIn } from "./sessionMock";

test.beforeEach(({ page }) => signedIn(page));

/** Phase 4 step 1 part D: the audit log screen. The route is answered by a small in-test list. */

type Entry = { atUtcMs: number; actor: string; actorKind: "user" | "ai"; action: string; target: string | null };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

const T = Date.UTC(2026, 11, 10, 12, 0, 0);
function entries(): Entry[] {
  return [
    { atUtcMs: T + 3000, actor: "admin", actorKind: "user", action: "account.role_change", target: "anna → dj" },
    { atUtcMs: T + 2000, actor: "helper", actorKind: "ai", action: "settings.save", target: "voice" },
    { atUtcMs: T + 1000, actor: "admin", actorKind: "user", action: "account.create", target: "anna" },
    { atUtcMs: T, actor: "admin", actorKind: "user", action: "weird.new.kind", target: null },
  ];
}
type Mock = { list: Entry[]; pageSize: number; requests: URLSearchParams[]; fail: boolean };
const fresh = (over: Partial<Mock> = {}): Mock => ({ list: entries(), pageSize: 50, requests: [], fail: false, ...over });

async function mockAudit(page: Page, mock: Mock): Promise<void> {
  await page.route("**/api/admin/audit**", async (route) => {
    const q = new URL(route.request().url()).searchParams;
    mock.requests.push(q);
    if (mock.fail) return json(route, 503, { ok: false, error: { code: "SERVICE_UNAVAILABLE", message: "x" } });
    const before = q.get("before");
    const from = q.get("from");
    const to = q.get("to");
    const actor = q.get("actor");
    const rows = mock.list.filter(
      (e) => (before === null || e.atUtcMs < Number(before)) && (from === null || e.atUtcMs >= Number(from)) && (to === null || e.atUtcMs < Number(to)) && (actor === null || e.actor === actor),
    );
    const shown = rows.slice(0, mock.pageSize);
    const last = shown.at(-1);
    return json(route, 200, { ok: true, entries: shown, next: rows.length > mock.pageSize && last !== undefined ? String(last.atUtcMs) : null });
  });
}
async function open(page: Page, mock: Mock, width = 1280, theme: "light" | "dark" = "light") {
  await mockAudit(page, mock);
  await openPage(page, "/admin/settings/audit-log", { width, height: 800 }, theme);
}

test.describe("audit log screen", () => {
  test("shows time, who and a plain sentence, with a badge for AI entries", async ({ page }) => {
    await open(page, fresh());
    await expect(page.getByRole("heading", { level: 1, name: "Audit log" })).toBeVisible();
    await expect(page.getByRole("row")).toHaveCount(5);
    await expect(page.getByRole("row", { name: /Changed the role of anna → dj/ })).toContainText("admin");
    await expect(page.getByRole("row", { name: /Saved the voice settings/ })).toContainText("by AI");
    await expect(page.getByRole("row", { name: /Created the account anna/ })).not.toContainText("by AI");
    await expect(page.getByRole("row", { name: /Changed something/ })).toBeVisible();
    await expect(page.locator("main")).not.toContainText("weird.new.kind");
  });

  test("filters by person and by day and sends them to the server", async ({ page }) => {
    const mock = fresh();
    await open(page, mock);
    await page.getByLabel("Person's username").fill("helper");
    await page.getByRole("button", { name: "Show" }).click();
    await expect(page.getByRole("row")).toHaveCount(2);
    expect(mock.requests.at(-1)?.get("actor")).toBe("helper");
    await page.getByRole("button", { name: "Clear" }).click();
    await expect(page.getByRole("row")).toHaveCount(5);
    await page.getByLabel("From").fill("2099-01-01");
    await page.getByRole("button", { name: "Show" }).click();
    await expect(page.getByText("No changes match these filters.")).toBeVisible();
    const sent = mock.requests.at(-1);
    expect(Number(sent?.get("from"))).toBeGreaterThan(T);
    expect(sent?.get("to")).toBeNull();
  });

  test("the end day is included, and a backwards range cannot be sent", async ({ page }) => {
    const mock = fresh();
    await open(page, mock);
    await page.getByLabel("To").fill("2026-01-02");
    await page.getByLabel("From").fill("2026-01-03");
    await expect(page.getByText("Pick a day on or after the start.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Show" })).toBeDisabled();
    await page.getByLabel("From").fill("2026-01-02");
    await page.getByRole("button", { name: "Show" }).click();
    const sent = mock.requests.at(-1);
    expect(Number(sent?.get("to")) - Number(sent?.get("from"))).toBeGreaterThanOrEqual(23 * 3_600_000);
    expect(Number(sent?.get("to")) - Number(sent?.get("from"))).toBeLessThanOrEqual(25 * 3_600_000);
  });

  for (const width of [320, 1280]) {
    test(`the backwards-range message leaves the filters readable at ${width}`, async ({ page }) => {
      await open(page, fresh());
      await page.setViewportSize({ width, height: 800 });
      await page.getByLabel("To").fill("2026-01-02");
      await page.getByLabel("From").fill("2026-01-03");
      await expect(page.getByText("Pick a day on or after the start.")).toBeVisible();
      for (const field of [page.getByLabel("From"), page.getByLabel("To")]) {
        const box = await field.boundingBox();
        expect(box?.y).toBeGreaterThanOrEqual(0);
        expect(box?.width).toBeGreaterThanOrEqual(130);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    });
  }

  test("Show more adds the next page and then goes away", async ({ page }) => {
    await open(page, fresh({ pageSize: 3 }));
    await expect(page.getByRole("row")).toHaveCount(4);
    await page.getByRole("button", { name: "Show more" }).click();
    await expect(page.getByRole("row")).toHaveCount(5);
    await expect(page.getByRole("button", { name: "Show more" })).toHaveCount(0);
  });

  test("an empty log and a failed load each say so plainly", async ({ page }) => {
    const mock = fresh({ list: [], fail: true });
    await open(page, mock);
    await expect(page.getByRole("alert")).toContainText("Could not load the audit log");
    mock.fail = false;
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByText("Changes to accounts and settings will appear here.")).toBeVisible();
  });
});

test.describe("audit log layout", () => {
  for (const width of WIDTHS) {
    for (const theme of THEMES) {
      test(`no sideways scroll at ${width}px, ${theme}`, async ({ page }) => {
        await open(page, fresh(), width, theme);
        await expect(page.getByRole("row")).toHaveCount(5);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow).toBeLessThanOrEqual(0);
      });
    }
  }
});

test("the filter is in the address", async ({ page }) => {
  const mock = fresh();
  await mockAudit(page, mock);
  await openPage(page, "/admin/settings/audit-log?person=helper", { width: 1280 }, "light");
  await expect(page.getByLabel("Person's username")).toHaveValue("helper");
  await expect.poll(() => mock.requests.at(-1)?.get("actor")).toBe("helper");
  await page.getByRole("button", { name: "Clear" }).click();
  await expect(page).toHaveURL(/audit-log$/);
  await expect(page.getByLabel("Person's username")).toHaveValue("");
});
