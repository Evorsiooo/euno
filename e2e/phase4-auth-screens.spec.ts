import { expect, test, type Page } from "@playwright/test";
import { openPage, THEMES, WIDTHS } from "./uiHelpers";
import { signedIn } from "./sessionMock";

test.beforeEach(({ page }) => signedIn(page));

/**
 * Phase 4 step 1: the sign-in, reset-code and first-admin screens. The auth routes are answered by the test, so
 * these specs check the screens (flows, texts, double press, layout, keyboard), not the server; the server side
 * has its own tests (`tests/worker/accountRoutes.test.ts`).
 */

type Answer = { status: number; body: unknown };
const OK_ADMIN: Answer = { status: 200, body: { ok: true, user: { username: "admin", role: "admin" } } };
const OK_DJ: Answer = { status: 200, body: { ok: true, user: { username: "dj", role: "dj" } } };

async function answerWith(page: Page, path: string, answer: Answer, hits: string[] = [], delayMs = 0): Promise<void> {
  await page.route(`**${path}`, async (route) => {
    hits.push(route.request().postData() ?? "");
    if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
    await route.fulfill({ status: answer.status, contentType: "application/json", body: JSON.stringify(answer.body) });
  });
}

const fill = async (page: Page, label: string, value: string) => page.getByLabel(label, { exact: true }).fill(value);

test.describe("sign in", () => {
  test("an admin lands on Admin and a DJ on Studio", async ({ page }) => {
    await answerWith(page, "/api/auth/sign-in", OK_ADMIN);
    await openPage(page, "/sign-in", { width: 375 }, "light");
    await fill(page, "Username", "admin");
    await fill(page, "Password", "a long enough password");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/admin$/);

    await page.unroute("**/api/auth/sign-in");
    await answerWith(page, "/api/auth/sign-in", OK_DJ);
    // As after signing out: a remembered sign-in would be sent straight on.
    await page.evaluate(() => window.localStorage.clear());
    await openPage(page, "/sign-in", { width: 375 }, "light");
    await fill(page, "Username", "dj");
    await fill(page, "Password", "a long enough password");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/studio$/);
  });

  test("a refused sign-in shows one plain sentence and keeps what was typed", async ({ page }) => {
    await answerWith(page, "/api/auth/sign-in", { status: 401, body: { ok: false, error: { code: "SIGN_IN_FAILED", message: "Sign-in failed." } } });
    await openPage(page, "/sign-in", { width: 375 }, "light");
    await fill(page, "Username", "nobody");
    await fill(page, "Password", "wrong password here");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("alert")).toHaveText("Sign-in failed. Check your details and try again.");
    await expect(page.getByLabel("Username", { exact: true })).toHaveValue("nobody");
    await expect(page.getByLabel("Password", { exact: true })).toHaveValue("wrong password here");
  });

  test("the error clears when the form is sent again", async ({ page }) => {
    await answerWith(page, "/api/auth/sign-in", { status: 401, body: { ok: false } }, [], 300);
    await openPage(page, "/sign-in", { width: 375 }, "light");
    await fill(page, "Username", "a");
    await fill(page, "Password", "b");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("alert")).toBeVisible();
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test("too many tries and a server failure each have their own plain sentence", async ({ page }) => {
    await answerWith(page, "/api/auth/sign-in", { status: 429, body: { ok: false } });
    await openPage(page, "/sign-in", { width: 375 }, "light");
    await fill(page, "Username", "a");
    await fill(page, "Password", "b");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("alert")).toHaveText("Too many tries. Wait a moment and try again.");

    await page.unroute("**/api/auth/sign-in");
    await answerWith(page, "/api/auth/sign-in", { status: 503, body: { ok: false } });
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("alert")).toHaveText("Something went wrong. Try again in a moment.");
  });

  test("a second press while the first request runs sends nothing more", async ({ page }) => {
    const hits: string[] = [];
    await answerWith(page, "/api/auth/sign-in", OK_ADMIN, hits, 400);
    await openPage(page, "/sign-in", { width: 375 }, "light");
    await fill(page, "Username", "admin");
    await fill(page, "Password", "a long enough password");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("button", { name: "Signing in" })).toBeDisabled();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/admin$/);
    expect(hits).toHaveLength(1);
  });

  test("a network failure is the same plain sentence, not a blank screen", async ({ page }) => {
    await page.route("**/api/auth/sign-in", (route) => route.abort("connectionfailed"));
    await openPage(page, "/sign-in", { width: 375 }, "light");
    await fill(page, "Username", "a");
    await fill(page, "Password", "b");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("alert")).toHaveText("Something went wrong. Try again in a moment.");
    await expect(page.getByRole("button", { name: "Sign in" })).toBeEnabled();
  });

  test("the Public footer link opens the sign-in screen", async ({ page }) => {
    await openPage(page, "/", { width: 1280 }, "light");
    await page.getByRole("contentinfo").getByRole("link", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/sign-in$/);
    await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
  });
});

test.describe("reset code", () => {
  test("a good code leads back to sign in; the form sends only the code and the new password", async ({ page }) => {
    const hits: string[] = [];
    await answerWith(page, "/api/auth/reset", { status: 200, body: { ok: true } }, hits);
    await openPage(page, "/sign-in", { width: 375 }, "light");
    await page.getByRole("link", { name: "Have a reset code?" }).click();
    await expect(page).toHaveURL(/\/sign-in\/reset$/);
    await fill(page, "Reset code", "ABCD-1234");
    await fill(page, "New password", "a brand new password");
    await page.getByRole("button", { name: "Change password" }).click();
    await expect(page.getByRole("status")).toContainText("Your password was changed");
    expect(JSON.parse(hits[0] ?? "{}")).toEqual({ code: "ABCD-1234", password: "a brand new password" });
    await page.getByRole("button", { name: "Go to sign in" }).click();
    await expect(page).toHaveURL(/\/sign-in$/);
  });

  test("a bad code says so without saying why", async ({ page }) => {
    await answerWith(page, "/api/auth/reset", { status: 400, body: { ok: false, error: { code: "RESET_FAILED", message: "Reset failed." } } });
    await openPage(page, "/sign-in/reset", { width: 375 }, "light");
    await fill(page, "Reset code", "nope");
    await fill(page, "New password", "a brand new password");
    await page.getByRole("button", { name: "Change password" }).click();
    await expect(page.getByRole("alert")).toHaveText("That code did not work. Ask an admin for a new one.");
  });
});

test.describe("input the server refuses", () => {
  const INVALID: Answer = { status: 400, body: { ok: false, error: { code: "INVALID_INPUT", message: "Invalid request parameters" } } };

  test("reset and setup show their own plain hint, also at 320px without sideways scroll", async ({ page }) => {
    await answerWith(page, "/api/auth/reset", INVALID);
    await openPage(page, "/sign-in/reset", { width: 320 }, "dark");
    await fill(page, "Reset code", "ABCD");
    await fill(page, "New password", "x");
    await page.getByRole("button", { name: "Change password" }).click();
    await expect(page.getByRole("alert")).toHaveText("Check the new password. It may be too short.");

    await answerWith(page, "/api/auth/setup", INVALID);
    await openPage(page, "/setup", { width: 320 }, "dark");
    await fill(page, "Setup code", "code");
    await fill(page, "Username", "no spaces");
    await fill(page, "Password", "x");
    await page.getByRole("button", { name: "Create admin" }).click();
    await expect(page.getByRole("alert")).toContainText("The username may use letters, numbers");
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    expect(wide).toBe(false);
  });

  test("leaving the screen while the request runs does not move the person afterwards", async ({ page }) => {
    await answerWith(page, "/api/auth/sign-in", OK_ADMIN, [], 600);
    await openPage(page, "/sign-in", { width: 375 }, "light");
    await fill(page, "Username", "admin");
    await fill(page, "Password", "a long enough password");
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.getByRole("link", { name: "Have a reset code?" }).click();
    await expect(page).toHaveURL(/\/sign-in\/reset$/);
    await page.waitForTimeout(1000);
    await expect(page).toHaveURL(/\/sign-in\/reset$/);
  });
});

test.describe("first-admin setup", () => {
  test("success lands on Admin; a refusal shows the single setup sentence", async ({ page }) => {
    await answerWith(page, "/api/auth/setup", { status: 400, body: { ok: false, error: { code: "SETUP_FAILED", message: "Setup failed." } } });
    await openPage(page, "/setup", { width: 375 }, "light");
    await fill(page, "Setup code", "wrong");
    await fill(page, "Username", "admin");
    await fill(page, "Password", "a long enough password");
    await page.getByRole("button", { name: "Create admin" }).click();
    await expect(page.getByRole("alert")).toHaveText("Setup could not be completed. Check the code and try again.");

    await page.unroute("**/api/auth/setup");
    await answerWith(page, "/api/auth/setup", OK_ADMIN);
    await page.getByRole("button", { name: "Create admin" }).click();
    await expect(page).toHaveURL(/\/admin$/);
  });

  test("the setup screen is not linked from anywhere", async ({ page }) => {
    for (const path of ["/", "/sign-in", "/sign-in/reset", "/studio", "/admin"]) {
      await openPage(page, path, { width: 1280 }, "light");
      expect(await page.locator('a[href="/setup"]').count()).toBe(0);
    }
  });
});

test.describe("layout and keyboard", () => {
  for (const path of ["/sign-in", "/sign-in/reset", "/setup"]) {
    for (const width of WIDTHS) {
      for (const theme of THEMES) {
        test(`${path} fits at ${width}px in ${theme}, every control is 44px, Tab reaches each once`, async ({ page }) => {
          await openPage(page, path, { width, height: 700 }, theme);
          const metrics = await page.evaluate(() => ({
            scrollWidth: document.documentElement.scrollWidth,
            clientWidth: document.documentElement.clientWidth,
            // The skip link is shown, at full size, only when it has focus.
            small: [...document.querySelectorAll<HTMLElement>("button, input, a:not(.sr-only)")]
              .map((el) => ({ name: el.getAttribute("aria-label") ?? el.textContent ?? el.id, h: el.getBoundingClientRect().height }))
              .filter((c) => c.h < 44),
          }));
          expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth);
          expect(metrics.small).toEqual([]);

          const expected = await page.locator("input, button:not([disabled]), a[href]").count();
          const seen = new Set<string>();
          for (let i = 0; i < expected; i += 1) {
            await page.keyboard.press("Tab");
            seen.add(await page.evaluate(() => {
              const el = document.activeElement;
              return el === null ? "" : `${el.tagName}:${el.getAttribute("name") ?? el.textContent ?? ""}`;
            }));
          }
          expect(seen.size).toBe(expected);
        });
      }
    }
  }
});
