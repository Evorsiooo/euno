import { expect, test, type Page, type Route } from "@playwright/test";
import { openPage } from "./uiHelpers";
import { signedIn } from "./sessionMock";

test.beforeEach(({ page }) => signedIn(page));

/** Outside sign-in, the hand-over from another site, empty forms, the ended session and where focus goes (ux-spec 3.6). */

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
const DESKTOP = { width: 1280, height: 800 };
const signedInAs = (role: string, username: string | null = "sam") => ({ ok: true, user: { username, role } });

async function rules(page: Page, label: string | null) {
  await page.route("**/api/auth/rules", (route) =>
    json(route, { ok: true, rules: { usernameMinLength: 3, usernameMaxLength: 30, passwordMinLength: 10, passwordMaxLength: 100 }, external: label === null ? null : { label } }),
  );
}

test("offers the outside provider only when one is set up, and says when it failed", async ({ page }) => {
  await rules(page, "Station account");
  await openPage(page, "/sign-in?failed=1", DESKTOP, "light");
  await expect(page.getByRole("link", { name: "Sign in with Station account" })).toHaveAttribute("href", "/api/auth/external/start");
  await expect(page.getByText("Sign-in failed. Try again.")).toBeVisible();
  await rules(page, null);
  await openPage(page, "/sign-in", DESKTOP, "light");
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Sign in with/ })).toHaveCount(0);
});

test("comes back from the outside provider to the screen the person was on", async ({ page }) => {
  await rules(page, "Station account");
  await page.route("**/api/auth/session", (route) => json(route, signedInAs("admin", null)));
  // A page that goes on by itself stands in for the provider: WebKit cannot be handed a mocked redirect.
  await page.route("**/api/auth/external/start", (route) => route.fulfill({ contentType: "text/html", body: '<script>location.replace("/sign-in?done=1")</script>' }));
  await openPage(page, "/sign-in?next=%2Fadmin%2Fusers", DESKTOP, "light");
  await page.getByRole("link", { name: "Sign in with Station account" }).click();
  await expect(page).toHaveURL(/\/admin\/users$/);
});

test("an empty form sends nothing, names the field and focuses it; a refusal marks the fields", async ({ page }) => {
  let sent = 0;
  await page.route("**/api/auth/sign-in", (route) => {
    sent += 1;
    return json(route, { ok: false, error: { code: "SIGN_IN_FAILED" } }, 401);
  });
  await openPage(page, "/sign-in", DESKTOP, "light");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Enter your username.")).toBeVisible();
  await expect(page.getByLabel("Username")).toBeFocused();
  await expect(page.getByLabel("Username")).toHaveAttribute("aria-invalid", "true");
  expect(sent).toBe(0);
  await page.getByLabel("Username").fill("sam");
  await page.getByLabel("Password").fill("wrong password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Sign-in failed. Check your details and try again.")).toBeVisible();
  await expect(page.getByLabel("Password")).toHaveAttribute("aria-invalid", "true");
});

test("the plain layout has a skip link", async ({ page }) => {
  await openPage(page, "/sign-in", DESKTOP, "light");
  const skip = page.getByRole("link", { name: "Skip to content" });
  await skip.focus();
  await skip.press("Enter");
  await expect(page.locator("#main")).toBeFocused();
});

test("a hand-over from another site takes the token off the address and signs in on Continue", async ({ page }) => {
  let token = "";
  await page.route("**/api/auth/sso", (route) => {
    token = (route.request().postDataJSON() as { token: string }).token;
    return json(route, signedInAs("dj", null));
  });
  await page.route("**/api/auth/session", (route) => json(route, signedInAs("dj", null)));
  await openPage(page, "/sign-in/sso#token=abc.def.ghi", DESKTOP, "light");
  await expect(page).toHaveURL(/\/sign-in\/sso$/);
  expect(token).toBe("");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/studio$/);
  expect(token).toBe("abc.def.ghi");
  // Signed in from another site: no local password to change.
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Change password" })).toHaveCount(0);
});

test("a screen says when the session has ended and brings the person back after signing in", async ({ page }) => {
  let ended = false;
  await page.addInitScript(() => window.localStorage.setItem("euno:signed-in", "1"));
  await page.route("**/api/auth/session", (route) => (ended ? json(route, {}, 401) : json(route, signedInAs("admin"))));
  await page.route("**/api/admin/users**", (route) => (ended ? json(route, {}, 401) : json(route, { ok: true, users: [], next: null })));
  await page.route("**/api/auth/sign-in", (route) => {
    ended = false;
    return json(route, signedInAs("admin"));
  });
  await openPage(page, "/admin/users", DESKTOP, "light");
  await expect(page.getByText("No people yet")).toBeVisible();
  ended = true;
  await page.getByRole("tab", { name: "DJs" }).click();
  const prompt = page.getByRole("alertdialog", { name: "Your session has ended" });
  await expect(prompt).toBeVisible();
  await prompt.getByRole("button", { name: "Stay here" }).click();
  await expect(prompt).toBeHidden();
  await page.getByRole("tab", { name: "Admins" }).click();
  await prompt.getByRole("button", { name: "Sign in" }).click();
  await page.getByLabel("Username").fill("sam");
  await page.getByLabel("Password").fill("a long password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/admin\/users$/);
});

// The list can answer before the dialog has finished closing, or well after it.
for (const delay of [0, 100, 600]) test(`after deleting an account, focus goes to the next person (list answers in ${delay} ms)`, async ({ page }) => {
  const user = (username: string) => ({ username, role: "dj", createdAtUtcMs: 0, you: false });
  let users = [user("ann"), user("ben"), user("cat")];
  await page.route("**/api/auth/session", (route) => json(route, signedInAs("admin")));
  await page.route("**/api/admin/users**", async (route) => {
    if (route.request().method() === "POST") {
      users = users.filter((u) => u.username !== "ben");
      return json(route, { ok: true });
    }
    await new Promise((resolve) => setTimeout(resolve, delay));
    return json(route, { ok: true, users, next: null });
  });
  await openPage(page, "/admin/users", DESKTOP, "light");
  await page.getByRole("button", { name: "Manage ben" }).click();
  await page.getByRole("button", { name: "Delete account" }).click();
  await page.getByRole("button", { name: "Delete account" }).click();
  await expect(page.getByRole("button", { name: "Manage ben" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Manage cat" })).toBeFocused();
});

test("on a phone, closing Change password from the menu returns to its button", async ({ page }) => {
  await page.route("**/api/auth/session", (route) => json(route, signedInAs("admin")));
  await openPage(page, "/admin", { width: 375, height: 700 }, "light");
  await page.getByRole("button", { name: "Open menu" }).click();
  const opener = page.getByRole("dialog").locator('button[title="Change password"]');
  await opener.click();
  await page.getByRole("dialog", { name: "Change password" }).getByRole("button", { name: "Close" }).click();
  await expect(opener).toBeFocused();
});
