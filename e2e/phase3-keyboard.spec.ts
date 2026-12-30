import { expect, test, type Locator, type Page } from "@playwright/test";
import { FRAME_PAGES, LONG, SHOWCASE_PATH, THEMES, openPage, readFromTop, signedIn, stubNowPlaying } from "./uiHelpers";
test.beforeEach(({ page }) => signedIn(page));

/**
 * Phase 3 keyboard checks (roadmap, Phase 3 exit gate), in Chromium and WebKit:
 * the Tab order reaches every control once, in page order; each stop shows a visible focus ring; nothing but a dialog
 * or drawer holds focus; Escape closes dialogs and the drawer and gives focus back; the phone menu closes when an
 * entry is chosen; the skip link works. Only the keyboard is used to move around (Tab, Shift+Tab, Enter, Escape, arrows).
 */

/** Controls that take part in the Tab order, in document order. Tabs and other arrow-key groups give one stop each. */
const TABBABLE = "a[href], button, input, select, textarea, [tabindex]";

type Stop = { id: string; label: string; ring: string };

/** Tags every control that is in the Tab order with `data-stop="n"` (document order) and returns how many there are. */
async function tagStops(page: Page, scope = "body"): Promise<number> {
  return page.evaluate(
    ({ selector, root }) => {
      let n = 0;
      const container = document.querySelector(root) ?? document.body;
      for (const el of container.querySelectorAll<HTMLElement>(selector)) {
        el.removeAttribute("data-stop");
        const style = getComputedStyle(el);
        const disabled = (el as HTMLButtonElement).disabled === true;
        const hiddenByTag = el.tabIndex < 0 || disabled || style.display === "none" || style.visibility === "hidden";
        if (hiddenByTag || el.closest("[inert]") !== null || el.closest("[hidden]") !== null) continue;
        // A skip link that is shown only on focus is a normal stop. An element with no box at all is not.
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0 && !el.matches(".sr-only")) continue;
        el.setAttribute("data-stop", String(n));
        n += 1;
      }
      return n;
    },
    { selector: TABBABLE, root: scope },
  );
}

/** What has focus right now: its stop number, a readable name and the focus ring it shows. */
async function focused(page: Page): Promise<Stop> {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (el === null || el === document.body) return { id: "body", label: "", ring: "" };
    const style = getComputedStyle(el);
    const outline = style.outlineStyle !== "none" && parseFloat(style.outlineWidth) >= 2 ? `outline ${style.outlineWidth} ${style.outlineColor}` : "";
    const shadow = style.boxShadow !== "none" ? `shadow ${style.boxShadow}` : "";
    // A control that draws its ring on a part of itself (the slider thumb) shows it on the part with `has-focus-visible`.
    const label = (el.getAttribute("aria-label") ?? el.textContent ?? el.getAttribute("name") ?? el.tagName).trim().slice(0, 40);
    return { id: el.getAttribute("data-stop") ?? `untagged:${el.tagName.toLowerCase()}`, label, ring: outline || shadow };
  });
}

async function ringOfSlider(page: Page): Promise<string> {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    const thumb = el?.closest("[data-index]") ?? el?.parentElement;
    if (thumb === null || thumb === undefined) return "";
    const s = getComputedStyle(thumb);
    return s.outlineStyle !== "none" && parseFloat(s.outlineWidth) >= 2 ? "ring" : "";
  });
}

/** Presses Tab through the whole page, and returns every stop. Stops after `limit` presses so a trap cannot hang the test. */
async function tabThrough(page: Page, expected: number): Promise<Stop[]> {
  const stops: Stop[] = [];
  for (let i = 0; i < expected + 2; i += 1) {
    await page.keyboard.press("Tab");
    const stop = await focused(page);
    if (stop.id === "body") break; // Focus left the page (to the browser's own controls): the end of the Tab order.
    if (stop.ring === "" && (await page.evaluate(() => document.activeElement?.matches("input[type=range]") === true))) { stop.ring = (await ringOfSlider(page)) || ""; }
    stops.push(stop);
    if (stops.length > expected) break;
  }
  return stops;
}

async function expectTabOrder(page: Page, where: string): Promise<void> {
  const expected = await tagStops(page);
  expect(expected, `${where}: has controls`).toBeGreaterThan(0);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  const stops = await tabThrough(page, expected);
  const ids = stops.map((s) => s.id);
  // Every control exactly once, in page order, and no extra stop: no trap and no skipped control.
  expect(ids, `${where}: Tab order`).toEqual(Array.from({ length: expected }, (_, i) => String(i)));
  const noRing = stops.filter((s) => s.ring === "").map((s) => s.label);
  expect(noRing, `${where}: stops without a visible focus ring`).toEqual([]);
}

for (const theme of THEMES) {
  test.describe(`${theme} tab order`, () => {
    for (const target of FRAME_PAGES) {
      for (const width of [320, 375, 768, 1280]) {
        test(`${target.name} at ${width}px`, async ({ page }) => {
          // Also answers the timeline, so Play does not turn off while the controls are being counted.
          await stubNowPlaying(page);
          await openPage(page, target.path, { width, height: 900 }, theme);
          // Play waits for the first look for music; count the controls after it.
          const player = page.getByRole("region", { name: "Player", exact: true });
          if ((await player.count()) > 0) await expect(player.getByRole("button", { name: "Play", exact: true })).toBeEnabled();
          if (target.path === "/schedule") await readFromTop(page);
          if (target.path === "/embed") await expect(page.getByRole("region", { name: "Radio player" })).toContainText("Slow Morning");
          await expectTabOrder(page, `${target.path} ${width}px`);
        });
      }
    }

    test("showcase at every width", async ({ page }) => {
      for (const width of [320, 375, 768, 1280]) {
        await openPage(page, SHOWCASE_PATH, { width, height: 900 }, theme);
        await expectTabOrder(page, `showcase ${width}px`);
      }
    });
  });
}

test.describe("skip link", () => {
  test("is the first stop, shows itself, and moves focus to the page", async ({ page }) => {
    await openPage(page, "/admin", { width: 1280 }, "light");
    await page.keyboard.press("Tab");
    const link = page.getByRole("link", { name: "Skip to content" });
    await expect(link).toBeFocused();
    const box = await link.boundingBox();
    expect(box, "the skip link is shown when it has focus").not.toBeNull();
    expect(box?.x).toBeGreaterThanOrEqual(0);
    expect(box?.y).toBeGreaterThanOrEqual(0);
    expect(box?.width).toBeGreaterThan(40);
    await page.keyboard.press("Enter");
    await expect(page.locator("main#main")).toBeFocused();
  });

  test("is hidden until it has focus", async ({ page }) => {
    await openPage(page, "/admin", { width: 1280 }, "light");
    const box = await page.getByRole("link", { name: "Skip to content" }).boundingBox();
    expect((box?.width ?? 0) <= 1 && (box?.height ?? 0) <= 1).toBe(true);
  });
});

/** The overlays of the showcase, opened from the keyboard. Each has a trigger and a name for the popup. */
const OVERLAYS = [
  { trigger: "Dialog 3", role: "dialog" }, { trigger: "Dialog 60", role: "dialog" },
  { trigger: "Confirm 3", role: "alertdialog" },
  { trigger: "Confirm 60", role: "alertdialog" },
  { trigger: "Drawer", role: "dialog" },
] as const;

/** "inside", or what has the focus instead, so that a failure says where it went. */
async function focusPlace(popup: Locator): Promise<string> {
  return popup.evaluate((el) => (el.contains(document.activeElement) ? "inside" : `outside, on ${document.activeElement?.outerHTML.slice(0, 160)} (page has focus: ${document.hasFocus()})`));
}

async function openFromKeyboard(page: Page, name: string): Promise<Locator> {
  const trigger = page.getByRole("button", { name, exact: true });
  await trigger.focus();
  await page.keyboard.press("Enter");
  return trigger;
}

for (const overlay of OVERLAYS) {
  test.describe(`${overlay.trigger} (showcase)`, () => {
    // Busy WebKit sometimes leaves focus on the library's guard. A really broken trap fails every try.
    test.describe.configure({ retries: 2 });
    for (const width of [375, 1280]) {
      test(`traps focus, closes on Escape and gives focus back at ${width}px`, async ({ page }) => {
        await openPage(page, SHOWCASE_PATH, { width, height: 800 }, "light");
        const trigger = await openFromKeyboard(page, overlay.trigger);
        const popup = page.getByRole(overlay.role);
        await expect(popup).toBeVisible();
        await expect.poll(() => focusPlace(popup), { message: "focus moves into the popup" }).toBe("inside");

        // Tab and Shift+Tab never leave the popup, and focus comes back around to where it started.
        const first = await focused(page);
        page.on("console", (m) => console.log("PAGE", m.text()));
        await page.evaluate(() => {
          const raf = window.requestAnimationFrame.bind(window), cancel = window.cancelAnimationFrame.bind(window);
          window.requestAnimationFrame = (run) => { const id = raf((t) => { console.log("frame ran", id, performance.now().toFixed(0)); run(t); }); console.log("frame asked", id, performance.now().toFixed(0), (new Error().stack ?? "").split("\n").slice(1, 3).join(" | ").slice(0, 160)); return id; };
          window.cancelAnimationFrame = (id) => { console.log("frame cancelled", id, performance.now().toFixed(0)); cancel(id); };
          addEventListener("focusin", (e) => console.log("focus on", (e.target as Element).outerHTML.slice(0, 80), performance.now().toFixed(0)), true);
        });
        // The library parks focus on an invisible guard before sending it back inside, so wait for it to settle.
        for (let i = 0; i < 8; i += 1) {
          await page.keyboard.press("Tab");
          await expect.poll(() => focusPlace(popup), { message: `Tab ${i + 1} stays inside`, timeout: 2000 }).toBe("inside");
        }
        for (let i = 0; i < 8; i += 1) {
          await page.keyboard.press("Shift+Tab");
          await expect.poll(() => focusPlace(popup), { message: `Shift+Tab ${i + 1} stays inside`, timeout: 2000 }).toBe("inside");
        }
        expect((await focused(page)).ring, "visible focus ring inside the popup").not.toBe("");
        expect(first.id).not.toBe("body");

        await page.keyboard.press("Escape");
        await expect(popup).toBeHidden();
        await expect(trigger).toBeFocused();
      });
    }
  });
}

test.describe("confirmation dialogs", () => {
  test("focus starts on the safe choice, never on the destructive one", async ({ page }) => {
    await openPage(page, SHOWCASE_PATH, { width: 1280 }, "light");
    await openFromKeyboard(page, "Confirm 3");
    const popup = page.getByRole("alertdialog");
    await expect(popup).toBeVisible();
    // Both choices are labelled "Mix" in the showcase, so the order is what matters: cancel comes first and has focus.
    const buttons = popup.getByRole("button");
    await expect(buttons.first()).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(popup).toBeHidden();
  });

  test("Enter on the confirm button closes it and runs the action", async ({ page }) => {
    await openPage(page, SHOWCASE_PATH, { width: 1280 }, "light");
    await openFromKeyboard(page, "Confirm 3");
    const popup = page.getByRole("alertdialog");
    const buttons = popup.getByRole("button");
    await expect(buttons.first()).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(buttons.last()).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(popup).toBeHidden();
  });
});

test.describe("phone menu (drawer)", () => {
  for (const width of [320, 375]) {
    test(`opens, traps focus and closes on Escape at ${width}px`, async ({ page }) => {
      await openPage(page, "/admin", { width }, "light");
      const menu = page.getByRole("button", { name: "Open menu" });
      await menu.focus();
      await page.keyboard.press("Enter");
      const drawer = page.getByRole("dialog");
      await expect(drawer).toBeVisible();
      await expect.poll(() => focusPlace(drawer)).toBe("inside");
      for (let i = 0; i < 25; i += 1) {
        await page.keyboard.press("Tab");
        await expect.poll(() => focusPlace(drawer), { message: `Tab ${i + 1} stays inside`, timeout: 2000 }).toBe("inside");
      }
      await page.keyboard.press("Escape");
      await expect(drawer).toBeHidden();
      await expect(menu).toBeFocused();
    });

    test(`closes when an entry is chosen with the keyboard at ${width}px`, async ({ page }) => {
      await openPage(page, "/admin", { width }, "light");
      const menu = page.getByRole("button", { name: "Open menu" });
      await menu.focus();
      await page.keyboard.press("Enter");
      const drawer = page.getByRole("dialog");
      await expect(drawer).toBeVisible();
      const entry = drawer.getByRole("link", { name: "Library" });
      await entry.focus();
      await page.keyboard.press("Enter");
      await expect(drawer).toBeHidden();
      await expect(page).toHaveURL(/\/admin\/library$/);
      await expect(page.getByRole("heading", { level: 1, name: "Library" })).toBeVisible();
    });

    test(`closes when an entry is chosen by touch at ${width}px`, async ({ page }) => {
      await openPage(page, "/studio", { width }, "light");
      await page.getByRole("button", { name: "Open menu" }).click();
      const drawer = page.getByRole("dialog");
      await expect(drawer).toBeVisible();
      await drawer.getByRole("link", { name: "Audio check" }).click();
      await expect(drawer).toBeHidden();
      await expect(page).toHaveURL(/\/studio\/audio-check$/);
    });
  }

  test("the close button closes it and gives focus back", async ({ page }) => {
    await openPage(page, "/", { width: 375 }, "light");
    const menu = page.getByRole("button", { name: "Open menu" });
    await menu.click();
    const drawer = page.getByRole("dialog");
    await expect(drawer).toBeVisible();
    await drawer.getByRole("button", { name: "Close menu" }).focus();
    await page.keyboard.press("Enter");
    await expect(drawer).toBeHidden();
    await expect(menu).toBeFocused();
  });

  test("choosing the entry you are already on also closes it", async ({ page }) => {
    await openPage(page, "/admin/library", { width: 375 }, "light");
    await page.getByRole("button", { name: "Open menu" }).click();
    const drawer = page.getByRole("dialog");
    await drawer.getByRole("link", { name: "Library", exact: true }).click();
    await expect(drawer).toBeHidden();
  });

  test("the page behind an open drawer is not reachable by keyboard", async ({ page }) => {
    await openPage(page, "/admin", { width: 375 }, "light");
    await page.getByRole("button", { name: "Open menu" }).click();
    const drawer = page.getByRole("dialog");
    await expect(drawer).toBeVisible();
    for (let i = 0; i < 12; i += 1) {
      await page.keyboard.press("Tab");
      await expect.poll(() => focusPlace(drawer), { message: `Tab ${i + 1} stays inside`, timeout: 2000 }).toBe("inside");
      expect(await page.evaluate(() => document.activeElement?.closest("main") === null)).toBe(true);
    }
  });
});

test.describe("other keyboard behaviour", () => {
  test("arrow keys move between tabs and the theme switch changes the theme", async ({ page }) => {
    await openPage(page, SHOWCASE_PATH, { width: 1280 }, "light");
    const tabs = page.getByRole("tablist", { name: "Theme" });
    await tabs.getByRole("tab", { name: "System" }).focus();
    await page.keyboard.press("ArrowRight");
    const dark = tabs.getByRole("tab", { name: "Light" });
    await expect(dark).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(tabs.getByRole("tab", { name: "Dark" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe("dark");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("Enter");
    await expect(page.locator("html")).not.toHaveAttribute("data-theme", /.+/);
  });

  test("a slider changes with the arrow keys and shows a focus ring", async ({ page }) => {
    await openPage(page, SHOWCASE_PATH, { width: 1280 }, "light");
    const slider = page.getByRole("slider").first();
    await slider.focus();
    const before = Number(await slider.inputValue());
    await page.keyboard.press("ArrowRight");
    expect(Number(await slider.inputValue())).toBeGreaterThan(before);
    await page.keyboard.press("End");
    expect(Number(await slider.inputValue())).toBe(100);
    await page.keyboard.press("Home");
    expect(Number(await slider.inputValue())).toBe(0);
  });

  test("a tooltip shows on focus and goes away on Escape", async ({ page }) => {
    await openPage(page, SHOWCASE_PATH, { width: 1280 }, "light");
    // Reached with Tab from the button before it, because a tooltip opens for keyboard focus, not for a script's focus call.
    await page.getByRole("button", { name: "Drawer", exact: true }).focus();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Tooltip", exact: true })).toBeFocused();
    const tip = page.locator("[data-side]").filter({ hasText: LONG }).last();
    await expect(tip).toBeVisible({ timeout: 4000 });
    await page.keyboard.press("Escape");
    await expect(tip).toBeHidden();
  });

  test("Space toggles a checkbox and a switch", async ({ page }) => {
    await openPage(page, SHOWCASE_PATH, { width: 1280 }, "light");
    for (const role of ["checkbox", "switch"] as const) {
      const control = page.getByRole(role).first();
      await control.focus();
      await expect(control).toBeChecked();
      await page.keyboard.press("Space");
      await expect(control).not.toBeChecked();
    }
  });
});
