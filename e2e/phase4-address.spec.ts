import { expect, test } from "@playwright/test";
import { openPage, signedIn } from "./uiHelpers";

/** ux-spec section 1: filters and the open record are in the address, so Back and links work. */

test.beforeEach(({ page }) => signedIn(page));

test("the role filter and the open account are in the address", async ({ page }) => {
  const users = [{ username: "anna", role: "dj", createdAtUtcMs: 1_700_100_000_000, you: false }];
  await page.route("**/api/admin/users**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, users, next: null }) }));
  await openPage(page, "/admin/users?role=dj&user=anna", { width: 1280 }, "light");
  await expect(page.getByRole("dialog")).toContainText("anna");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).toHaveURL(/\/admin\/users\?role=dj$/);
  await expect(page.getByRole("tab", { name: /DJ/ })).toHaveAttribute("aria-selected", "true");
  await page.goBack();
  await expect(page.getByRole("dialog")).toContainText("anna");
});

test("a day in the schedule's address that no calendar holds is ignored", async ({ page }) => {
  await page.route("**/api/admin/schedule**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, shows: [], people: [], timeZone: "Europe/Paris" }) }));
  await openPage(page, "/admin/schedule?view=day&day=-99999999999", { width: 1280 }, "light");
  await expect(page.getByRole("heading", { level: 1, name: "Schedule" })).toBeVisible();
  await expect(page.getByText("Could not load this page")).toHaveCount(0);
});

test("an account in the address is found on a later page of the list", async ({ page }) => {
  const row = (username: string) => ({ username, role: "dj", createdAtUtcMs: 1_700_100_000_000, you: false });
  await page.route("**/api/admin/users**", (route) => {
    const after = new URL(route.request().url()).searchParams.get("after");
    const body = after === null ? { ok: true, users: [row("anna")], next: "anna" } : { ok: true, users: [row("zoe")], next: null };
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  });
  await openPage(page, "/admin/users?user=zoe", { width: 1280 }, "light");
  await expect(page.getByRole("dialog")).toContainText("zoe");
});
