import { expect, test, type Page, type Route } from "@playwright/test";
import { openPage, THEMES, WIDTHS } from "./uiHelpers";
import { signedIn } from "./sessionMock";

test.beforeEach(({ page }) => signedIn(page));

/** Phase 4 step 1 part F2: the Appearance and Homepage settings pages, and the station's accent and theme on the page. */

const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
const BLOCKS = ["live", "nowPlaying", "upNext", "recent", "links"].map((id) => ({ id, enabled: true }));
type Group = Record<string, unknown>;
const NONE = { light: {}, dark: {} };
type Mock = { groups: Record<string, Group>; puts: { key: string; body: Group }[]; putStatus: number; failLoad: boolean };
const fresh = (over: Partial<Mock> = {}): Mock => ({
  groups: {
    appearance: { colors: NONE, themeDefault: "system", typePreset: "standard", design: "design-stage" },
    homepage: { blocks: BLOCKS, links: [] },
  },
  puts: [], putStatus: 200, failLoad: false, ...over,
});

async function mockSettings(page: Page, mock: Mock): Promise<void> {
  await page.route("**/api/station-settings", (route) => json(route, 200, { ok: true, settings: { appearance: mock.groups.appearance } }));
  await page.route("**/api/admin/settings/*", async (route) => {
    const key = new URL(route.request().url()).pathname.split("/").pop() ?? "";
    if (route.request().method() === "GET") return mock.failLoad ? json(route, 503, { ok: false }) : json(route, 200, { ok: true, settings: mock.groups[key] });
    const body = JSON.parse(route.request().postData() ?? "{}") as Group;
    mock.puts.push({ key, body });
    if (mock.putStatus === 200) mock.groups[key] = body;
    return json(route, mock.putStatus, { ok: mock.putStatus === 200 });
  });
}
async function open(page: Page, mock: Mock, path: string, width = 1280, theme: "light" | "dark" = "light") {
  await mockSettings(page, mock);
  await openPage(page, path, { width, height: 900 }, theme);
}

test.describe("accent and theme on the page", () => {
  test("the station's colours and theme are put on the page, and system leaves the device in charge", async ({ page }) => {
    const mock = fresh({ groups: { appearance: { colors: { light: {}, dark: { accent: "#ff8800", canvas: "#000000" } }, themeDefault: "dark", typePreset: "standard", design: "design-stage" }, homepage: { blocks: BLOCKS, links: [] } } });
    await open(page, mock, "/");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.locator("body")).toHaveCSS("background-color", "rgb(0, 0, 0)");
  });

  test("system adds no theme of its own", async ({ page }) => {
    await open(page, fresh(), "/");
    await expect(page.locator("html")).not.toHaveAttribute("data-theme", /.+/);
  });
});

const visitors = (page: Page, name: string) => page.getByRole("radiogroup", { name: "Light or dark for visitors" }).getByRole("radio", { name, exact: true });

test.describe("Appearance page", () => {
  test("picks a ready-made theme, changes a colour with the picker and saves", async ({ page }) => {
    const mock = fresh();
    await open(page, mock, "/admin/settings/appearance");
    await expect(page.getByRole("heading", { level: 1, name: "Appearance" })).toBeVisible();
    await expect(page.getByRole("radio", { name: /Paper/ })).toBeChecked();
    await page.getByRole("radio", { name: "Slate" }).click();
    await page.getByRole("button", { name: /^Main button:/ }).click();
    await page.getByRole("textbox", { name: "Hex code" }).fill("#ff8800");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Main button: #ff8800. Change" })).toBeVisible();
    await visitors(page, "Dark").click();
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
    const sent = mock.puts[0]?.body as { colors: { light: Record<string, string>; dark: Record<string, string> } };
    expect(sent.colors.light).toMatchObject({ accent: "#ff8800", canvas: "#f4f6f8" });
    expect(sent.colors.dark.canvas).toBe("#0f1318");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  });

  test("the picker works from the keyboard", async ({ page }) => {
    await open(page, fresh(), "/admin/settings/appearance");
    await page.getByRole("button", { name: /^Main button:/ }).click();
    await page.getByRole("slider", { name: "Main button: hue" }).press("Shift+ArrowRight");
    await page.getByRole("slider", { name: "Main button: strength and brightness" }).press("Shift+ArrowUp");
    await expect(page.getByRole("textbox", { name: "Hex code" })).not.toHaveValue("#7bc14e");
  });

  test("text that cannot be read is named and cannot be saved", async ({ page }) => {
    await open(page, fresh(), "/admin/settings/appearance", 1280, "light");
    await page.getByRole("button", { name: /^Text:/ }).click();
    await page.getByRole("textbox", { name: "Hex code" }).fill("#ffffff");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("status").filter({ hasText: 'Light: "Text" is hard to read on "Panels".' })).toBeVisible();
    await expect(page.getByRole("button", { name: "Save changes" })).toBeDisabled();
  });

  test("the preview shows the public Home with the unsaved look, and the lettering is saved", async ({ page }) => {
    const mock = fresh();
    await open(page, mock, "/admin/settings/appearance");
    const preview = page.frameLocator('iframe[title="Preview of the public Home"]');
    await page.getByRole("radio", { name: "Device fonts" }).click();
    await visitors(page, "Dark").click();
    await page.getByRole("tab", { name: "Dark" }).click();
    // What the page inside the frame really shows, not the text of the style that was added.
    const shown = () => preview.locator("html").evaluate((root) => ({ scheme: getComputedStyle(root).colorScheme, font: getComputedStyle(root).getPropertyValue("--font-display") }));
    await expect.poll(async () => (await shown()).scheme).toBe("dark");
    await expect(preview.locator("html")).toHaveAttribute("data-theme", "dark");
    expect((await shown()).font).toContain("system-ui");
    // Nothing is saved by looking.
    expect(mock.puts).toEqual([]);
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
    expect(mock.puts[0]?.body).toMatchObject({ typePreset: "device", themeDefault: "dark" });
    await expect(page.locator("html")).toHaveAttribute("data-type", "device");
  });

  test("the preview can be scrolled to the bottom of the Home", async ({ page }) => {
    await open(page, fresh(), "/admin/settings/appearance");
    // Short enough that the Home does not fit whole.
    await page.setViewportSize({ width: 1280, height: 480 });
    const box = page.getByRole("region", { name: "Preview, scrolls" });
    const tall = () => box.evaluate((element) => element.scrollHeight > element.clientHeight);
    await expect.poll(tall).toBe(true);
    // The box holds the whole page: nothing is left to scroll inside the frame itself.
    const frame = page.frameLocator('iframe[title="Preview of the public Home"]');
    await expect.poll(() => frame.locator("html").evaluate((root) => root.scrollHeight - root.clientHeight)).toBeLessThanOrEqual(1);
  });

  test("with large text on a phone, both buttons of the save bar stay on screen", async ({ page }) => {
    await open(page, fresh(), "/admin/settings/appearance");
    await page.setViewportSize({ width: 375, height: 720 });
    await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
    await visitors(page, "Dark").click();
    for (const name of ["Discard", "Save changes"]) await expect(page.getByRole("button", { name })).toBeInViewport({ ratio: 1 });
  });

  test("a refused save says what to check, and editing again clears the message", async ({ page }) => {
    const mock = fresh({ putStatus: 400 });
    await open(page, mock, "/admin/settings/appearance");
    await visitors(page, "Dark").click();
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("alert")).toContainText("Check the details and try again.");
    await visitors(page, "Light").click();
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test("a failed load shows a plain error with Try again, which works", async ({ page }) => {
    const mock = fresh({ failLoad: true });
    await open(page, mock, "/admin/settings/appearance");
    await expect(page.getByRole("alert")).toContainText("Could not load these settings");
    mock.failLoad = false;
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(visitors(page, "Dark")).toBeVisible();
  });
});

test.describe("Homepage page", () => {
  const names = (page: Page) => page.getByRole("list", { name: "Homepage blocks" }).getByRole("switch");

  test("lists the blocks in order, switches one off and moves one with the buttons", async ({ page }) => {
    const mock = fresh();
    await open(page, mock, "/admin/settings/homepage");
    await expect(names(page)).toHaveCount(5);
    await expect(names(page).first()).toHaveAccessibleName("Live show banner");
    await page.getByRole("button", { name: "Move Up next up" }).click();
    await expect(names(page).nth(1)).toHaveAccessibleName("Up next");
    await expect(page.getByRole("button", { name: "Move Live show banner up" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Move Custom links down" })).toBeDisabled();
    await names(page).nth(3).click();
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
    const sent = mock.puts[0]?.body as { blocks: { id: string; enabled: boolean }[]; links: unknown[] };
    expect(sent.blocks.map((b) => b.id)).toEqual(["live", "upNext", "nowPlaying", "recent", "links"]);
    expect(sent.blocks.find((b) => b.id === "recent")?.enabled).toBe(false);
  });

  test("moves a block by dragging its row", async ({ page }) => {
    const mock = fresh();
    await open(page, mock, "/admin/settings/homepage");
    const rows = page.getByRole("list", { name: "Homepage blocks" }).getByRole("listitem");
    await rows.nth(2).dragTo(rows.nth(0));
    await expect(names(page).first()).toHaveAccessibleName("Up next");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
    expect((mock.puts[0]?.body as { blocks: { id: string }[] }).blocks.map((b) => b.id)).toEqual(["upNext", "live", "nowPlaying", "recent", "links"]);
  });

  test("adds, edits and removes links, drops an empty row and holds back a bad address", async ({ page }) => {
    const mock = fresh();
    await open(page, mock, "/admin/settings/homepage");
    await expect(page.getByText("No links yet.")).toBeVisible();
    await page.getByRole("button", { name: "Add a link" }).click();
    await page.getByLabel("Link 1 label").fill("About");
    await page.getByLabel("Link 1 address").fill("javascript:alert(1)");
    await expect(page.getByText("Each link needs a label and a web address")).toBeVisible();
    await expect(page.getByRole("button", { name: "Save changes" })).toBeDisabled();
    await page.getByLabel("Link 1 address").fill("https://example.org/about");
    await page.getByRole("button", { name: "Add a link" }).click();
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
    expect((mock.puts[0]?.body as { links: unknown[] }).links).toEqual([{ label: "About", url: "https://example.org/about" }]);
    await page.getByRole("button", { name: "Remove link 1" }).click();
    await expect(page.getByLabel("Link 1 label")).toHaveValue("");
    await page.getByRole("button", { name: "Remove link 1" }).click();
    await expect(page.getByLabel("Link 1 label")).toHaveCount(0);
    // After Remove the focus goes to "Add a link", never to a button that now belongs to another row.
    await expect(page.getByRole("button", { name: "Add a link" })).toBeFocused();
  });

  test("the Add button stops at the most links", async ({ page }) => {
    const links = Array.from({ length: 12 }, (_, i) => ({ label: `L${i}`, url: "https://example.org" }));
    await open(page, fresh({ groups: { appearance: { colors: NONE, themeDefault: "system", typePreset: "standard", design: "design-stage" }, homepage: { blocks: BLOCKS, links } } }), "/admin/settings/homepage");
    await expect(page.getByRole("button", { name: "Add a link" })).toBeDisabled();
  });
});

test.describe("look settings layout", () => {
  for (const path of ["/admin/settings/appearance", "/admin/settings/homepage"]) {
    for (const width of WIDTHS) {
      for (const theme of THEMES) {
        test(`${path} has no sideways scroll at ${width}px, ${theme}`, async ({ page }) => {
          await open(page, fresh(), path, width, theme);
          await expect(page.getByRole("form")).toBeVisible();
          expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
        });
      }
    }
  }
});

test.describe("Rotation settings page (Phase 4 step 2, part E3)", () => {
  const ROTATION = { trackSeparationMinutes: 240, artistSeparationMinutes: 60, albumSeparationMinutes: 120 };
  const withRotation = (over: Partial<Mock> = {}) => fresh({ ...over, groups: { ...fresh().groups, rotation: ROTATION } });

  test("shows the three windows with their saved numbers and saves changed ones", async ({ page }) => {
    const mock = withRotation();
    await open(page, mock, "/admin/settings/rotation");
    await expect(page.getByRole("heading", { level: 1, name: "Rotation" })).toBeVisible();
    await expect(page.getByLabel("Same track again after (minutes)")).toHaveValue("240");
    await expect(page.getByLabel("Same artist again after (minutes)")).toHaveValue("60");
    await expect(page.getByLabel("Same album again after (minutes)")).toHaveValue("120");
    await page.getByLabel("Same artist again after (minutes)").fill("0");
    // Ask at the very moment "Saved." first appears in the page, before any later effect could have run.
    await page.evaluate(() => {
      const w = window as unknown as { askedAtSaved?: boolean };
      const watch = new MutationObserver(() => {
        if (w.askedAtSaved !== undefined || !document.body.textContent?.includes("Saved.")) return;
        const e = new Event("beforeunload", { cancelable: true });
        window.dispatchEvent(e);
        w.askedAtSaved = e.defaultPrevented;
      });
      watch.observe(document.body, { childList: true, subtree: true, characterData: true });
    });
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { askedAtSaved?: boolean }).askedAtSaved)).toBe(false);
    // After a save nothing is "unsaved": closing the page must not ask.
    expect(await page.evaluate(() => { const e = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; })).toBe(false);
    expect(mock.puts).toEqual([{ key: "rotation", body: { trackSeparationMinutes: 240, artistSeparationMinutes: 0, albumSeparationMinutes: 120 } }]);
  });

  test("a number that is not whole is refused before anything is sent, and what was typed stays", async ({ page }) => {
    const mock = withRotation();
    await open(page, mock, "/admin/settings/rotation");
    await page.getByLabel("Same track again after (minutes)").fill("1.5");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Enter a whole number.")).toBeVisible();
    await expect(page.getByLabel("Same track again after (minutes)")).toHaveValue("1.5");
    expect(mock.puts).toEqual([]);
  });

  test("a refused save and a failed load each say so in plain words", async ({ page }) => {
    const mock = withRotation({ putStatus: 400 });
    await open(page, mock, "/admin/settings/rotation");
    await page.getByLabel("Same album again after (minutes)").fill("99999999");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Check the details and try again.")).toBeVisible();
    expect(mock.puts).toEqual([{ key: "rotation", body: { trackSeparationMinutes: 240, artistSeparationMinutes: 60, albumSeparationMinutes: 99_999_999 } }]);
    await page.getByLabel("Same album again after (minutes)").fill("");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Enter a whole number.")).toBeVisible();
    expect(mock.puts).toHaveLength(1);
    const down = withRotation({ failLoad: true });
    const other = await page.context().newPage();
    await signedIn(other);
    await open(other, down, "/admin/settings/rotation");
    await expect(other.getByText("Could not load these settings")).toBeVisible();
  });

  for (const width of WIDTHS) {
    for (const theme of THEMES) {
      test(`fits at ${width}px in ${theme}`, async ({ page }) => {
        await open(page, withRotation(), "/admin/settings/rotation", width, theme);
        await expect(page.getByLabel("Same track again after (minutes)")).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      });
    }
  }
});
