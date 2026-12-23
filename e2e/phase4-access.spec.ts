import { expect, test, type Page } from "@playwright/test";
import { signedIn } from "./sessionMock";

/** Who sees what (ux-spec section 1). The server's refusals are covered by the route tests; this is what the screens draw. */

const signedOut = (page: Page) => page.route("**/api/auth/session", (route) => route.fulfill({ status: 401, contentType: "application/json", body: '{"ok":false}' }));

test("a visitor is asked to sign in, and is brought back to the page", async ({ page }) => {
  await signedOut(page);
  await page.goto("/admin/library");
  await expect(page.getByText("Sign in to open this page.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add tracks" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Playlists" })).toHaveCount(0);
  await page.getByRole("main").getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fadmin%2Flibrary$/);
});

for (const [role, path] of [["listener", "/studio"], ["listener", "/admin"], ["dj", "/admin/users"]] as const) {
  test(`a ${role} cannot open ${path}`, async ({ page }) => {
    await signedIn(page, role);
    await page.goto(path);
    await expect(page.getByText("Your account cannot open this page.")).toBeVisible();
  });
}

test("a DJ opens the Studio", async ({ page }) => {
  await signedIn(page, "dj");
  await page.goto("/studio/audio-check");
  await expect(page.getByRole("heading", { name: "Audio check" })).toBeVisible();
  await expect(page.getByText("Your account cannot open this page.")).toHaveCount(0);
});
