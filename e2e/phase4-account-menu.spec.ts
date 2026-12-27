import { expect, test, type Page } from "@playwright/test";
import { openPage, THEMES, WIDTHS } from "./uiHelpers";

/** Phase 4 step 1 part B: the account menu, Change password and Sign out. The auth routes are answered by the test. */

type Role = "admin" | "dj" | "listener";

async function signedIn(page: Page, role: Role, username: string | null = "anna"): Promise<void> {
  // The Public pages only ask who is signed in when this browser remembers a sign-in.
  await page.addInitScript(() => window.localStorage.setItem("euno:signed-in", "1"));
  await page.route("**/api/auth/session", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, user: { username, role } }) }),
  );
  await page.route("**/api/auth/rules", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, rules: { usernameMinLength: 3, usernameMaxLength: 32, passwordMinLength: 12, passwordMaxLength: 128 } }) }),
  );
}

const menu = (page: Page) => page.getByRole("navigation", { name: "Account" }).first();

test.describe("account menu", () => {
  test("signed out, Studio and Admin show one Sign in link", async ({ page }) => {
    await page.route("**/api/auth/session", (route) => route.fulfill({ status: 401, contentType: "application/json", body: '{"ok":false}' }));
    await openPage(page, "/admin", { width: 1280 }, "light");
    // Someone signed out gets the public page, whose account is behind the corner button.
    await page.getByRole("button", { name: "Open menu" }).click();
    await expect(menu(page).getByRole("link", { name: "Sign in" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign out" })).toHaveCount(0);
  });

  test("a server failure also shows only Sign in, never an error text", async ({ page }) => {
    await page.route("**/api/auth/session", (route) => route.fulfill({ status: 503, contentType: "application/json", body: '{"ok":false}' }));
    await openPage(page, "/studio", { width: 1280 }, "light");
    await expect(menu(page).getByRole("link", { name: "Sign in" })).toBeVisible();
  });

  for (const role of ["admin", "dj"] as const) {
    test(`a ${role} sees the name, the role and the way back to the public site`, async ({ page }) => {
      await signedIn(page, role);
      await openPage(page, role === "admin" ? "/admin" : "/studio", { width: 1280 }, "light");
      await expect(menu(page)).toContainText("anna");
      for (const label of ["Public site", "Studio", "Admin"]) {
        await expect(menu(page).getByRole("link", { name: label })).toHaveCount(label === "Public site" ? 1 : 0);
      }
    });
  }

  test("a listener's footer offers Your settings and Sign out, and no panel", async ({ page }) => {
    await signedIn(page, "listener");
    await openPage(page, "/", { width: 1280 }, "light");
    await page.getByRole("button", { name: "Open menu" }).click();
    await expect(menu(page).getByRole("button", { name: "Your settings" })).toBeVisible();
    await expect(menu(page).getByRole("button", { name: "Sign out" })).toBeVisible();
    await expect(menu(page).getByRole("link")).toHaveCount(0);
  });

  test("Sign out ends the session on the server and goes to Sign in", async ({ page }) => {
    await signedIn(page, "admin");
    const hits: string[] = [];
    await page.route("**/api/auth/sign-out", (route) => {
      hits.push(route.request().method());
      return route.fulfill({ status: 200, contentType: "application/json", body: '{"ok":true}' });
    });
    await openPage(page, "/admin", { width: 1280 }, "light");
    await menu(page).getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/sign-in$/);
    expect(hits).toEqual(["POST"]);
  });

  test("Sign out still signs the person out of the page when the network fails", async ({ page }) => {
    await signedIn(page, "admin");
    await page.route("**/api/auth/sign-out", (route) => route.abort("connectionfailed"));
    await openPage(page, "/admin", { width: 1280 }, "light");
    await menu(page).getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/sign-in$/);
  });

  test("on a phone the account menu is in the drawer", async ({ page }) => {
    await signedIn(page, "admin");
    await openPage(page, "/admin", { width: 375 }, "dark");
    await page.getByRole("button", { name: "Open menu" }).click();
    const drawer = page.getByRole("dialog");
    await expect(drawer.getByRole("navigation", { name: "Account" })).toContainText("anna");
    await drawer.getByRole("link", { name: "Live" }).click();
    await expect(page).toHaveURL(/\/studio$/);
    await expect(drawer).toHaveCount(0);
  });

  test("a Public page asks nothing about the session when this browser has no sign-in hint", async ({ page }) => {
    const calls: string[] = [];
    await page.route("**/api/auth/session", (route) => {
      calls.push(route.request().url());
      return route.fulfill({ status: 401, contentType: "application/json", body: "{}" });
    });
    await openPage(page, "/", { width: 375 }, "light");
    await page.getByRole("button", { name: "Open menu" }).click();
    await expect(page.getByRole("navigation", { name: "Account" }).getByRole("link", { name: "Sign in" })).toBeVisible();
    await page.waitForTimeout(300);
    expect(calls).toEqual([]);
  });

  test("the Public menu shows the way into the panel and Sign out, not the whole menu", async ({ page }) => {
    await signedIn(page, "dj");
    await openPage(page, "/", { width: 375 }, "light");
    await page.getByRole("button", { name: "Open menu" }).click();
    const footer = page.getByRole("navigation", { name: "Account" });
    await expect(footer.getByRole("link", { name: "Studio" })).toBeVisible();
    await expect(footer.getByRole("link", { name: "Public site" })).toHaveCount(0);
    await expect(footer.getByRole("button", { name: "Sign out" })).toBeVisible();
  });
});

test.describe("change password", () => {
  async function openDialog(page: Page) {
    await openPage(page, "/admin", { width: 1280 }, "light");
    await menu(page).getByRole("button", { name: "Your settings" }).click();
    return page.getByRole("dialog", { name: "Your settings" });
  }

  test("shows the length rule, sends both passwords and confirms", async ({ page }) => {
    await signedIn(page, "admin");
    const bodies: string[] = [];
    await page.route("**/api/auth/change-password", (route) => {
      bodies.push(route.request().postData() ?? "");
      return route.fulfill({ status: 200, contentType: "application/json", body: '{"ok":true}' });
    });
    const dialog = await openDialog(page);
    await expect(dialog.getByText("At least 12 characters.")).toBeVisible();
    await dialog.getByLabel("Current Euno password", { exact: true }).fill("old password here");
    await dialog.getByLabel("New password", { exact: true }).fill("a brand new password");
    await dialog.getByRole("button", { name: "Change password" }).click();
    await expect(dialog.getByRole("status")).toHaveText("Password changed.");
    expect(JSON.parse(bodies[0] ?? "{}")).toEqual({ currentPassword: "old password here", newPassword: "a brand new password" });
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("each refusal has its own plain sentence and keeps what was typed", async ({ page }) => {
    await signedIn(page, "admin");
    let answer: { status: number; body: unknown } = { status: 400, body: { ok: false, error: { code: "CHANGE_FAILED", message: "Change failed." } } };
    await page.route("**/api/auth/change-password", (route) => route.fulfill({ status: answer.status, contentType: "application/json", body: JSON.stringify(answer.body) }));
    const dialog = await openDialog(page);
    await dialog.getByLabel("Current Euno password", { exact: true }).fill("wrong one");
    await dialog.getByLabel("New password", { exact: true }).fill("short");
    const send = () => dialog.getByRole("button", { name: "Change password" }).click();
    await send();
    await expect(dialog.getByRole("alert")).toHaveText("Could not change the password. Check your details and try again.");
    answer = { status: 400, body: { ok: false, error: { code: "INVALID_INPUT", message: "Invalid request parameters" } } };
    await send();
    await expect(dialog.getByRole("alert")).toHaveText("The new password needs at least 12 characters.");
    answer = { status: 429, body: { ok: false } };
    await send();
    await expect(dialog.getByRole("alert")).toHaveText("Too many tries. Wait a moment and try again.");
    await expect(dialog.getByLabel("Current Euno password", { exact: true })).toHaveValue("wrong one");
  });

  test("a second press while it runs sends one request; closing the dialog drops the typed passwords", async ({ page }) => {
    await signedIn(page, "admin");
    let count = 0;
    await page.route("**/api/auth/change-password", async (route) => {
      count += 1;
      await new Promise((resolve) => setTimeout(resolve, 400));
      await route.fulfill({ status: 200, contentType: "application/json", body: '{"ok":true}' });
    });
    const dialog = await openDialog(page);
    await dialog.getByLabel("Current Euno password", { exact: true }).fill("old password here");
    await dialog.getByLabel("New password", { exact: true }).fill("a brand new password");
    await dialog.getByRole("button", { name: "Change password" }).click();
    await expect(dialog.getByRole("button", { name: "Changing password" })).toBeDisabled();
    await page.keyboard.press("Enter");
    await expect(dialog.getByRole("status")).toBeVisible();
    expect(count).toBe(1);
    await dialog.getByRole("button", { name: "Close" }).click();
    const again = await (async () => {
      await menu(page).getByRole("button", { name: "Your settings" }).click();
      return page.getByRole("dialog");
    })();
    await expect(again.getByLabel("Current Euno password", { exact: true })).toHaveValue("");
  });

  test("light or dark chosen here is kept on the device", async ({ page }) => {
    await signedIn(page, "admin");
    const dialog = await openDialog(page);
    await dialog.getByRole("radio", { name: "Dark" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  });

  test("a person signed in from another site has no Change password", async ({ page }) => {
    await signedIn(page, "admin", null);
    await openPage(page, "/admin", { width: 1280 }, "light");
    await menu(page).getByRole("button", { name: "Your settings" }).click();
    const dialog = page.getByRole("dialog", { name: "Your settings" });
    await expect(dialog.getByRole("radiogroup", { name: "Light or dark" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Change password" })).toHaveCount(0);
  });
});

test.describe("layout and keyboard with the account menu", () => {
  for (const path of ["/", "/studio", "/admin"]) {
    for (const width of WIDTHS) {
      for (const theme of THEMES) {
        test(`${path} signed in fits at ${width}px in ${theme}, controls are big enough`, async ({ page }) => {
          await signedIn(page, "admin", "a-very-long-username-with-no-spaces-at-all-to-stress-wrapping");
          await openPage(page, path, { width, height: 700 }, theme);
          if (width < 768 && path !== "/") await page.getByRole("button", { name: "Open menu" }).click();
          const metrics = await page.evaluate(() => ({
            over: document.documentElement.scrollWidth > document.documentElement.clientWidth,
            small: [...document.querySelectorAll<HTMLElement>("nav[aria-label=Account] button, nav[aria-label=Account] a")].filter((el) => el.getBoundingClientRect().height > 0 && el.getBoundingClientRect().height < (document.querySelector("[data-shell=admin], [data-shell=studio]") ? 32 : 44)).map((el) => el.textContent),
          }));
          expect(metrics.over).toBe(false);
          expect(metrics.small).toEqual([]);
        });
      }
    }
  }
});
