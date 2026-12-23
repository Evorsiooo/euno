import { expect, test, type Page } from "@playwright/test";
import { fresh, json, open } from "./liveHelpers";
import { THEMES, WIDTHS } from "./uiHelpers";
import { signedIn } from "./sessionMock";

test.beforeEach(({ page }) => signedIn(page));

/** Co-hosting. The server is answered by the test; no voice provider is reached. */

async function mockCohosts(page: Page) {
  const show = { in: true };
  await page.route("**/api/studio/cohosts/join", (route) =>
    json(route, 200, { ok: true, status: "joined", join: { providerId: "none", clientKind: "none", endpoint: null, token: "t", expiresAtUtcMs: Date.now() + 600_000, roomRef: "r" } }),
  );
  await page.route("**/api/studio/cohosts/state", (route) => json(route, 200, show.in ? { ok: true, in: true, activeProviderId: "none", listenersPaused: false } : { ok: true, in: false }));
  await page.route("**/api/studio/cohosts/leave", (route) => json(route, 200, { ok: true }));
  // The list is the host's alone: anybody else is refused.
  await page.route("**/api/studio/cohosts/list", (route) => json(route, 409, { ok: false }));
  return show;
}

for (const width of WIDTHS) {
  for (const theme of THEMES) {
    test(`joins another DJ's show and leaves it at ${width}px in ${theme}`, async ({ page }) => {
      await mockCohosts(page);
      await open(page, fresh({ live: true, heldBy: "alex" }), width, theme);
      await page.getByRole("button", { name: "Join as co-host" }).click();
      await expect(page.getByText("CO-HOSTING")).toBeVisible();
      await expect(page.getByRole("button", { name: "Mute" })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      await page.screenshot({ path: `test-results/cohost/${width}-${theme}.png`, fullPage: true });
      await page.getByRole("button", { name: "Leave show" }).click();
      await expect(page.getByRole("button", { name: "Join as co-host" })).toBeVisible();
    });
  }
}

test("the host, in a second tab, is told they are live and is not offered to join", async ({ page }) => {
  await page.route("**/api/studio/cohosts/list", (route) => json(route, 200, { ok: true, cohosts: [] }));
  await open(page, fresh({ live: true, heldBy: "alex" }));
  await expect(page.getByText("You are already live in another tab or on another device.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Join as co-host" })).toHaveCount(0);
});

test("the host sees a co-host and removes them", async ({ page }) => {
  let listed = [{ userId: "u2", username: "robin" }];
  await page.route("**/api/studio/cohosts/list", (route) => json(route, 200, { ok: true, cohosts: listed }));
  await page.route("**/api/studio/cohosts/remove", (route) => {
    listed = [];
    return json(route, 200, { ok: true });
  });
  await open(page, fresh());
  await page.getByRole("button", { name: "Go live" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Go live" }).click();
  const list = page.getByRole("list", { name: "Co-hosts" });
  await expect(list).toContainText("robin");
  await list.getByRole("button", { name: "Remove" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click();
  await expect(list).toHaveCount(0);
});

for (const width of WIDTHS) {
  test(`keeps saying a co-host is on air on other pages, until they sign out, at ${width}px`, async ({ page }) => {
    await mockCohosts(page);
    await page.route("**/api/auth/sign-out", (route) => json(route, 200, { ok: true }));
    await open(page, fresh({ live: true, heldBy: "alex" }), width, "light");
    await page.getByRole("button", { name: "Join as co-host" }).click();
    await expect(page.getByRole("button", { name: "Leave show" })).toBeVisible();

    const menu = page.getByRole("button", { name: "Open menu" });
    const goTo = async (name: string) => {
      if (await menu.isVisible()) await menu.click();
      await page.getByRole("link", { name, exact: true }).click();
    };
    await goTo("Audio check");
    await expect(page.getByRole("heading", { name: "You are on air" })).toBeVisible();
    await expect(page.getByText("CO-HOSTING")).toBeVisible();
    await page.getByRole("button", { name: "Mute" }).click();
    await expect(page.getByRole("button", { name: "Unmute" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `test-results/cohost/bar-${width}.png` });

    if (await menu.isVisible()) await menu.click();
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page.getByText("CO-HOSTING")).toHaveCount(0);
  });
}
