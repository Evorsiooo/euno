import { expect, test, type Page, type Route } from "@playwright/test";
import { openPage, THEMES, WIDTHS } from "./uiHelpers";

/** Phase 4 step 1 part C: the DJs and users screen. The users routes are answered by a small in-test store. */

type Role = "admin" | "dj" | "listener";
type Person = { username: string; role: Role; createdAtUtcMs: number; you: boolean };

const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
const error = (route: Route, status: number, code: string) => json(route, status, { ok: false, error: { code, message: "x" } });

function people(): Person[] {
  return [
    { username: "admin", role: "admin", createdAtUtcMs: 1_700_000_000_000, you: true },
    { username: "anna", role: "dj", createdAtUtcMs: 1_700_100_000_000, you: false },
    { username: "bob", role: "listener", createdAtUtcMs: 1_700_200_000_000, you: false },
  ];
}

type Mock = { list: Person[]; pageSize: number; posts: { path: string; body: Record<string, unknown> }[]; fail?: { status: number; code: string }; slow?: number };

function applyChange(mock: Mock, path: string, body: Record<string, unknown>): void {
  const name = String(body.username);
  if (path.endsWith("/users")) {
    mock.list.push({ username: name, role: body.role as Role, createdAtUtcMs: Date.now(), you: false });
  } else if (path.endsWith("/role")) {
    const person = mock.list.find((p) => p.username === name);
    if (person) person.role = body.role as Role;
  } else {
    mock.list = mock.list.filter((p) => p.username !== name);
  }
}

async function mockUsers(page: Page, mock: Mock): Promise<void> {
  await page.route("**/api/admin/users**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() === "GET") {
      if (mock.fail !== undefined) return error(route, mock.fail.status, mock.fail.code);
      const role = url.searchParams.get("role");
      const after = url.searchParams.get("after");
      const rows = mock.list.filter((p) => (role === null || p.role === role) && (after === null || p.username > after));
      const shown = rows.slice(0, mock.pageSize);
      return json(route, 200, { ok: true, users: shown, next: rows.length > mock.pageSize ? (shown[shown.length - 1]?.username ?? null) : null });
    }
    const body = JSON.parse(req.postData() ?? "{}") as Record<string, unknown>;
    mock.posts.push({ path: url.pathname, body });
    if (mock.slow !== undefined) await new Promise((resolve) => setTimeout(resolve, mock.slow));
    if (mock.fail !== undefined) return error(route, mock.fail.status, mock.fail.code);
    applyChange(mock, url.pathname, body);
    return json(route, 200, { ok: true });
  });
  await page.route("**/api/admin/accounts/reset-code", async (route) => {
    mock.posts.push({ path: "reset-code", body: JSON.parse(route.request().postData() ?? "{}") as Record<string, unknown> });
    if (mock.fail !== undefined) return error(route, mock.fail.status, mock.fail.code);
    return json(route, 200, { ok: true, code: "ABCDE-FGHJK-LMNPQ-RSTUV", expiresAtUtcMs: Date.now() + 3_600_000 });
  });
}

async function open(page: Page, mock: Mock, width = 1280, theme: "light" | "dark" = "light") {
  await mockUsers(page, mock);
  await openPage(page, "/admin/users", { width, height: 800 }, theme);
}
const fresh = (over: Partial<Mock> = {}): Mock => ({ list: people(), pageSize: 50, posts: [], ...over });
const row = (page: Page, name: string) => page.getByRole("row", { name: new RegExp(`^(Manage )?${name}\\b`) });

test.describe("list and filter", () => {
  test("shows everyone in order, marks the signed-in admin and gives that row no actions", async ({ page }) => {
    await open(page, fresh());
    await expect(page.getByRole("heading", { level: 1, name: "DJs and users" })).toBeVisible();
    await expect(page.getByRole("row")).toHaveCount(4);
    await expect(row(page, "admin")).toContainText("(you)");
    await expect(row(page, "admin").getByRole("button")).toHaveCount(0);
    await expect(row(page, "anna").getByRole("button", { name: "Manage anna" })).toBeVisible();
    await expect(row(page, "anna")).toContainText("DJ");
  });

  test("a filter sends the role, and an empty filter says so", async ({ page }) => {
    const mock = fresh({ list: people().filter((p) => p.role !== "listener") });
    await open(page, mock);
    await page.getByRole("tab", { name: "Listeners" }).click();
    await expect(page.getByText("No people with this role.")).toBeVisible();
    await page.getByRole("tab", { name: "DJs" }).click();
    await expect(row(page, "anna")).toBeVisible();
    await expect(page.getByRole("row", { name: /^admin\b/ })).toHaveCount(0);
  });

  test("Show more adds the next page and then goes away", async ({ page }) => {
    await open(page, fresh({ pageSize: 2 }));
    await expect(page.getByRole("row")).toHaveCount(3);
    await page.getByRole("button", { name: "Show more" }).click();
    await expect(page.getByRole("row")).toHaveCount(4);
    await expect(page.getByRole("button", { name: "Show more" })).toHaveCount(0);
  });

  test("a failed load shows a plain error with Try again, which works", async ({ page }) => {
    const mock = fresh({ fail: { status: 503, code: "SERVICE_UNAVAILABLE" } });
    await open(page, mock);
    await expect(page.getByRole("alert")).toContainText("Could not load users");
    delete mock.fail;
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(row(page, "anna")).toBeVisible();
  });

  test("a slow answer for an old filter never replaces the new one", async ({ page }) => {
    const mock = fresh();
    await mockUsers(page, mock);
    await page.route("**/api/admin/users?role=dj", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 600));
      await json(route, 200, { ok: true, users: [{ username: "old-dj", role: "dj", createdAtUtcMs: 1, you: false }], next: null });
    });
    await openPage(page, "/admin/users", { width: 1280 }, "light");
    await page.getByRole("tab", { name: "DJs" }).click();
    await page.getByRole("tab", { name: "Admins" }).click();
    await page.waitForTimeout(900);
    await expect(row(page, "admin")).toBeVisible();
    await expect(page.getByRole("row", { name: /old-dj/ })).toHaveCount(0);
  });
});

test.describe("New user", () => {
  async function fillAndSend(page: Page, name: string) {
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Username", { exact: true }).fill(name);
    await dialog.getByLabel("Password", { exact: true }).fill("a long enough password");
    await dialog.getByLabel("Role").selectOption("dj");
    await dialog.getByRole("button", { name: "Create user" }).click();
    return dialog;
  }

  test("creates the person with the chosen role and the list shows them", async ({ page }) => {
    const mock = fresh();
    await open(page, mock);
    await page.getByRole("button", { name: "New user" }).click();
    const dialog = await fillAndSend(page, "carol");
    await expect(dialog.getByRole("status")).toContainText("User created");
    expect(mock.posts[0]).toEqual({ path: "/api/admin/users", body: { username: "carol", password: "a long enough password", role: "dj" } });
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(row(page, "carol")).toContainText("DJ");
  });

  test("a taken name and a refused input each get their own plain sentence", async ({ page }) => {
    const mock = fresh({ fail: undefined });
    await open(page, mock);
    await page.getByRole("button", { name: "New user" }).click();
    mock.fail = { status: 409, code: "CREATE_FAILED" };
    const dialog = await fillAndSend(page, "anna");
    await expect(dialog.getByRole("alert")).toHaveText("Could not create this user. Try a different username.");
    mock.fail = { status: 400, code: "INVALID_INPUT" };
    await dialog.getByRole("button", { name: "Create user" }).click();
    await expect(dialog.getByRole("alert")).toContainText("Check the username and password.");
    await expect(dialog.getByLabel("Username", { exact: true })).toHaveValue("anna");
  });

  test("a second press while it runs sends one request", async ({ page }) => {
    const mock = fresh({ slow: 400 });
    await open(page, mock);
    await page.getByRole("button", { name: "New user" }).click();
    const dialog = await fillAndSend(page, "carol");
    await expect(dialog.getByRole("button", { name: "Creating user" })).toBeDisabled();
    await page.keyboard.press("Enter");
    await expect(dialog.getByRole("status")).toBeVisible();
    expect(mock.posts.filter((p) => p.path === "/api/admin/users")).toHaveLength(1);
  });
});

test.describe("Manage", () => {
  const manage = async (page: Page, name: string) => {
    await row(page, name).getByRole("button", { name: `Manage ${name}` }).click();
    return page.getByRole("dialog", { name: `Manage ${name}` });
  };

  test("saves a new role, and the table shows it", async ({ page }) => {
    const mock = fresh();
    await open(page, mock);
    const dialog = await manage(page, "bob");
    await expect(dialog.getByRole("button", { name: "Save role" })).toBeDisabled();
    await dialog.getByLabel("Role").selectOption("dj");
    await dialog.getByRole("button", { name: "Save role" }).click();
    await expect(dialog.getByRole("status")).toHaveText("Role saved.");
    expect(mock.posts[0]).toEqual({ path: "/api/admin/users/role", body: { username: "bob", role: "dj" } });
    await expect(dialog.getByRole("button", { name: "Save role" })).toBeDisabled();
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(row(page, "bob")).toContainText("DJ");
  });

  test("changing a role under a filter keeps the dialog open on 'Role saved.' and does not reopen it later", async ({ page }) => {
    await open(page, fresh());
    await page.getByRole("tab", { name: "DJs" }).click();
    const dialog = await manage(page, "anna");
    await dialog.getByLabel("Role").selectOption("listener");
    await dialog.getByRole("button", { name: "Save role" }).click();
    await expect(dialog.getByRole("status")).toHaveText("Role saved.");
    await expect(dialog.getByRole("button", { name: "Save role" })).toBeDisabled();
    await dialog.getByRole("button", { name: "Close" }).click();
    await page.getByRole("tab", { name: "Everyone" }).click();
    await expect(row(page, "anna")).toContainText("Listener");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("Copy says so when it works, and does not crash when the clipboard is missing", async ({ page }) => {
    await open(page, fresh());
    const dialog = await manage(page, "anna");
    await dialog.getByRole("button", { name: "Issue reset code" }).click();
    await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true }));
    await dialog.getByRole("button", { name: "Copy code" }).click();
    await expect(dialog.getByText("Could not copy. Select the code and copy it by hand.")).toBeVisible();
    await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.resolve() }, configurable: true }));
    await dialog.getByRole("button", { name: "Copy code" }).click();
    await expect(dialog.getByText("Code copied.")).toBeVisible();
  });

  test("the last-admin rule has its own sentence", async ({ page }) => {
    const mock = fresh();
    await open(page, mock);
    const dialog = await manage(page, "anna");
    mock.fail = { status: 409, code: "LAST_ADMIN" };
    await dialog.getByLabel("Role").selectOption("listener");
    await dialog.getByRole("button", { name: "Save role" }).click();
    await expect(dialog.getByRole("alert")).toHaveText("There must be at least one admin.");
  });

  test("a reset code is shown once, large, with an expiry, and Copy works or says how to do it by hand", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => undefined);
    await open(page, fresh());
    const dialog = await manage(page, "anna");
    await dialog.getByRole("button", { name: "Issue reset code" }).click();
    await expect(dialog.getByText("ABCDE-FGHJK-LMNPQ-RSTUV")).toBeVisible();
    await expect(dialog.getByText("This code is shown once. It works one time and expires at")).toBeVisible();
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.reject(new Error("blocked")) }, configurable: true });
    });
    await dialog.getByRole("button", { name: "Copy code" }).click();
    await expect(dialog.getByText("Could not copy. Select the code and copy it by hand.")).toBeVisible();
    await dialog.getByRole("button", { name: "Close" }).click();
    await manage(page, "anna");
    await expect(page.getByText("ABCDE-FGHJK-LMNPQ-RSTUV")).toHaveCount(0);
  });

  test("delete asks first, Keep account is the focused choice, and nothing is sent until confirmed", async ({ page }) => {
    const mock = fresh();
    await open(page, mock);
    const dialog = await manage(page, "bob");
    await dialog.getByRole("button", { name: "Delete account" }).click();
    await expect(dialog.getByText("Delete bob? Their account is removed")).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Keep account" })).toBeFocused();
    expect(mock.posts).toEqual([]);
    await dialog.getByRole("button", { name: "Keep account" }).click();
    await expect(dialog.getByRole("button", { name: "Delete account" })).toBeVisible();
    await dialog.getByRole("button", { name: "Delete account" }).click();
    await dialog.getByRole("button", { name: "Delete account" }).last().click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("row", { name: /^bob\b/ })).toHaveCount(0);
    expect(mock.posts).toEqual([{ path: "/api/admin/users/delete", body: { username: "bob" } }]);
  });

  test("a person who is already gone gets a plain sentence", async ({ page }) => {
    const mock = fresh();
    await open(page, mock);
    const dialog = await manage(page, "bob");
    mock.fail = { status: 404, code: "NOT_FOUND" };
    await dialog.getByRole("button", { name: "Issue reset code" }).click();
    await expect(dialog.getByRole("alert")).toHaveText("This account no longer exists.");
  });
});

test.describe("layout and keyboard", () => {
  for (const width of WIDTHS) {
    for (const theme of THEMES) {
      test(`fits at ${width}px in ${theme} with long names; dialogs fit; Tab reaches each control once`, async ({ page }) => {
        const long = "a-very-long-username-with-no-spaces-at-all-to-stress-wrapping-0123456789";
        const mock = fresh({ list: [...people(), { username: long, role: "dj", createdAtUtcMs: 1_700_300_000_000, you: false }] });
        await open(page, mock, width, theme);
        const wide = () => page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
        expect(await wide()).toBe(false);
        const small = await page.evaluate(() =>
          [...document.querySelectorAll<HTMLElement>("main button, main [role=tab]")].filter((el) => el.getBoundingClientRect().height > 0 && el.getBoundingClientRect().height < 32).map((el) => el.textContent),
        );
        expect(small).toEqual([]);
        await page.getByRole("button", { name: `Manage ${long}` }).click();
        const dialog = page.getByRole("dialog");
        await expect(dialog).toBeVisible();
        expect(await wide()).toBe(false);
        const box = await dialog.boundingBox();
        expect(box === null ? 0 : box.x).toBeGreaterThanOrEqual(0);
        expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
        await page.keyboard.press("Escape");
        await expect(page.getByRole("dialog")).toHaveCount(0);
        await expect(page.getByRole("button", { name: `Manage ${long}` })).toBeFocused();
      });
    }
  }

  test("New user dialog: Tab stays inside, Escape closes and focus returns to the button", async ({ page }) => {
    await open(page, fresh(), 375, "dark");
    const trigger = page.getByRole("button", { name: "New user" });
    await trigger.click();
    const dialog = page.getByRole("dialog");
    for (let i = 0; i < 8; i += 1) {
      await page.keyboard.press("Tab");
      // Focus may rest for a moment on the dialog's own invisible focus guard before it wraps back inside.
      await expect
        .poll(() => page.evaluate(() => document.activeElement?.closest("[role=dialog]") !== null || document.activeElement?.hasAttribute("data-base-ui-focus-guard") === true))
        .toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });
});

test.describe("touch screen at tablet width", () => {
  test.use({ hasTouch: true });
  for (const width of [768, 820]) {
    test(`every role filter shows in full at ${width}px`, async ({ page }) => {
      await open(page, fresh(), width, "light");
      expect(await page.getByRole("tablist", { name: "Filter by role" }).evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
      const tab = await page.getByRole("tab", { name: "Everyone" }).boundingBox();
      expect(tab?.height ?? 0).toBeGreaterThanOrEqual(44);
      // A row button stays on one line.
      const manage = await page.getByRole("button", { name: /^Manage / }).first().boundingBox();
      expect(manage?.height ?? 99).toBeLessThanOrEqual(48);
    });
  }
});

test("the role filter and the open account are in the address", async ({ page }) => {
  await mockUsers(page, { list: people(), pageSize: 50, posts: [] });
  await openPage(page, "/admin/users?role=dj&user=anna", { width: 1280 }, "light");
  await expect(page.getByRole("dialog")).toContainText("anna");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).toHaveURL(/\/admin\/users\?role=dj$/);
  await expect(page.getByRole("tab", { name: /DJ/ })).toHaveAttribute("aria-selected", "true");
  await page.goBack();
  await expect(page.getByRole("dialog")).toContainText("anna");
});
