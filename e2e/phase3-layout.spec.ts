import { expect, test, type Page } from "@playwright/test";
import {
  FRAME_PAGES,
  LONG_UNBROKEN,
  SHORT,
  SHOWCASE_PATH,
  TABLET_PX,
  THEMES,
  WIDTHS,
  measureBoxes,
  measureSpacing,
  measureTargets,
  measureWidth,
  openPage,
  stressFrameText,
} from "./uiHelpers";
import { signedIn } from "./sessionMock";

test.beforeEach(({ page }) => signedIn(page));

/**
 * Phase 3 geometry checks (roadmap, Phase 3 exit gate), in Chromium and WebKit:
 * (a) no sideways overflow and the page is as wide as the window,
 * (b) no overlapping boxes, no cut-off text, columns aligned,
 * (c) control sizes (design guide section 6), and still pages under reduced motion.
 * Each page is checked at 320, 375, 768 and 1280 px, light and dark. The empty frames are checked again with
 * every label replaced by a 3-character and by a 60-character unbroken text; the showcase already carries both.
 */

async function expectClean(page: Page, where: string): Promise<void> {
  const width = await measureWidth(page);
  expect(width.scrollWidth, `${where}: page scrolls sideways`).toBeLessThanOrEqual(width.clientWidth);
  expect(width.overflowing, `${where}: boxes stick out of the window`).toEqual([]);
  // The page is as wide as the window. From tablet width the strip of a classic scrollbar is reserved on purpose
  // (`scrollbar-gutter: stable`, index.css); on a phone width nothing may be reserved.
  const gap = width.windowWidth - width.bodyWidth;
  if (width.windowWidth < TABLET_PX) expect(gap, `${where}: page narrower than window`).toBe(0);
  else expect(gap, `${where}: page narrower than window by more than a scrollbar`).toBeLessThanOrEqual(24);
  expect(await measureBoxes(page), `${where}: box problems`).toEqual([]);
}

for (const theme of THEMES) {
  for (const width of WIDTHS) {
    test.describe(`${theme} ${width}px`, () => {
      for (const target of FRAME_PAGES) {
        test(`frame ${target.name}`, async ({ page }) => {
          await openPage(page, target.path, { width }, theme);
          await expectClean(page, `${target.path} as built`);
          const labels = await stressFrameText(page, SHORT);
          // The embed frame holds only an empty slot, so it has no label to stress.
          if (target.path !== "/embed") expect(labels).toBeGreaterThan(0);
          await expectClean(page, `${target.path} with 3-character labels`);
          await stressFrameText(page, LONG_UNBROKEN);
          await expectClean(page, `${target.path} with 60-character labels`);
        });
      }

      test("showcase", async ({ page }) => {
        await openPage(page, SHOWCASE_PATH, { width }, theme);
        await expectClean(page, "showcase");
      });
    });
  }
}

test.describe("shell geometry", () => {
  for (const width of WIDTHS.filter((w) => w >= TABLET_PX)) {
    test(`side menu beside the page at ${width}px`, async ({ page }) => {
      await openPage(page, "/admin", { width }, "light");
      await expect(page.locator("aside")).toBeVisible();
      await expect(page.getByRole("banner")).toBeHidden();
      const aside = await page.locator("aside").boundingBox();
      const main = await page.locator("main#main").boundingBox();
      expect(aside?.x).toBe(0);
      // The page starts where the side menu ends: no gap, no overlap.
      expect(Math.abs((main?.x ?? -99) - ((aside?.x ?? 0) + (aside?.width ?? 0)))).toBeLessThanOrEqual(1);
    });
  }

  for (const width of WIDTHS.filter((w) => w >= TABLET_PX)) {
    for (const theme of THEMES) {
      for (const path of ["/admin", "/studio", "/admin/settings/limits", "/admin/users"]) {
        test(`station name row and page header line up at ${width}px, ${theme}, ${path}`, async ({ page }) => {
          await openPage(page, path, { width }, theme);
          const brand = await page.getByTestId("brand-row").boundingBox();
          // The title row: below desktop width a bar with filters has a second row under it.
          const bar = await page.locator("main#main header > div").first().boundingBox();
          expect(brand).not.toBeNull();
          expect(bar).not.toBeNull();
          // Same top, same height: the two thin lines meet and the two texts share one vertical centre.
          expect(Math.abs((brand?.y ?? 0) - (bar?.y ?? 99))).toBeLessThanOrEqual(1);
          expect(Math.abs((brand?.height ?? 0) - (bar?.height ?? 99))).toBeLessThanOrEqual(1);
          const centres = await page.evaluate(() => {
            const centre = (el: Element | null): number => {
              if (el === null) return -1;
              const range = document.createRange();
              range.selectNodeContents(el);
              const r = range.getBoundingClientRect();
              return r.top + r.height / 2;
            };
            return [centre(document.querySelector('[data-testid="brand-row"]')), centre(document.querySelector("main#main header h1, main#main header h2"))];
          });
          expect(centres[0]).toBeGreaterThan(0);
          expect(Math.abs((centres[0] ?? 0) - (centres[1] ?? 99))).toBeLessThanOrEqual(2);
        });
      }
    }
  }

  for (const width of WIDTHS.filter((w) => w < TABLET_PX)) {
    test(`header with the menu button across the window at ${width}px`, async ({ page }) => {
      await openPage(page, "/admin", { width }, "light");
      await expect(page.locator("aside")).toBeHidden();
      await expect(page.getByRole("banner")).toBeVisible();
      const header = await page.getByRole("banner").boundingBox();
      const main = await page.locator("main#main").boundingBox();
      expect(header?.x).toBe(0);
      expect(Math.abs((header?.width ?? 0) - width)).toBeLessThanOrEqual(1);
      expect(main?.x).toBe(0);
    });
  }

  test("menu entries share one left edge, second-level entries sit in their own column", async ({ page }) => {
    await openPage(page, "/admin/settings/limits", { width: 1280 }, "light");
    const edges = (selector: string) => page.locator(selector).evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().left)));
    const menu = await edges("aside nav a");
    expect(menu.length).toBeGreaterThan(5);
    expect(new Set(menu).size, "one left edge in the side menu").toBe(1);
    const second = await edges('nav[aria-label="Settings"] a');
    expect(second.length).toBeGreaterThan(1);
    expect(new Set(second).size, "one left edge in the second column").toBe(1);
    expect(second[0]).toBeGreaterThan(menu[0] ?? 0);
  });

  test("the empty slots take no space", async ({ page }) => {
    await openPage(page, "/studio", { width: 375 }, "light");
    const slots = page.locator("[data-slot]");
    expect(await slots.count()).toBeGreaterThan(0);
    for (const box of await slots.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height))) {
      expect(box).toBe(0);
    }
  });
});

test.describe("touch targets", () => {
  for (const theme of THEMES) {
    for (const width of [320, 768]) {
      test(`every control is big enough, ${theme} ${width}px`, async ({ page }) => {
        for (const path of [SHOWCASE_PATH, "/", "/admin/settings/limits"]) {
          await openPage(page, path, { width }, theme);
          expect(await measureTargets(page), `${path} controls too small`).toEqual([]);
          if (path !== SHOWCASE_PATH) {
            await stressFrameText(page, LONG_UNBROKEN);
            expect(await measureTargets(page), `${path} controls too small with 60-character labels`).toEqual([]);
          }
        }
      });
    }
  }

  for (const width of [320, 1280]) {
    test(`neighbouring buttons are 8 px apart, ${width}px`, async ({ page }) => {
      for (const path of [SHOWCASE_PATH, "/", "/admin/settings/limits"]) {
        await openPage(page, path, { width }, "light");
        expect(await measureSpacing(page), `${path} buttons too close`).toEqual([]);
      }
    });
  }

  test("the main-action button is 48 px high and the others 44", async ({ page }) => {
    await openPage(page, SHOWCASE_PATH, { width: 1280 }, "light");
    const group = page.getByText("Main action size (48 px), disabled, and icon buttons").locator("xpath=following-sibling::div[1]");
    const main = group.getByRole("button", { name: SHORT, exact: true }).first();
    expect(Math.round((await main.boundingBox())?.height ?? 0)).toBe(48);
    const regular = page.getByRole("button", { name: "Dialog 3", exact: true });
    expect(Math.round((await regular.boundingBox())?.height ?? 0)).toBe(44);
  });

  test("a table that scrolls sideways is a named stop of the Tab order in every browser", async ({ page }) => {
    await openPage(page, SHOWCASE_PATH, { width: 320 }, "light");
    const region = page.getByRole("region", { name: "Showcase table" });
    expect(await region.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    await region.focus();
    await expect(region).toBeFocused();
    expect(await region.getAttribute("tabindex")).toBe("0");
  });
});

test.describe("themes and motion", () => {
  test("dark and light really differ (light-dark() works in this engine)", async ({ page }) => {
    const lum = async (theme: "light" | "dark") => {
      await openPage(page, "/", { width: 375 }, theme);
      return page.evaluate(() => {
        const canvas = document.createElement("canvas");
        canvas.width = 1;
        canvas.height = 1;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (ctx === null) throw new Error("no canvas");
        ctx.fillStyle = "#808080";
        ctx.fillStyle = getComputedStyle(document.body).backgroundColor;
        ctx.fillRect(0, 0, 1, 1);
        const [r = 0, g = 0, b = 0] = ctx.getImageData(0, 0, 1, 1).data;
        return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      });
    };
    const light = await lum("light");
    const dark = await lum("dark");
    expect(light).toBeGreaterThan(0.6);
    expect(dark).toBeLessThan(0.25);
  });

  test("looping animations stop when the person asks for less motion", async ({ page }) => {
    const names = async (reduced: boolean) => {
      await openPage(page, SHOWCASE_PATH, { width: 768 }, "light", reduced);
      return page.evaluate(() => {
        const looping = Array.from(document.querySelectorAll<HTMLElement>(".motion-spin, .motion-pulse")).filter((el) => getComputedStyle(el).display !== "none");
        return looping.map((el) => getComputedStyle(el).animationName);
      });
    };
    const normal = await names(false);
    const reduced = await names(true);
    expect(normal.length).toBeGreaterThan(0);
    expect(normal.every((n) => n !== "none")).toBe(true);
    expect(reduced).toHaveLength(normal.length);
    expect(reduced.every((n) => n === "none")).toBe(true);
  });

  test("slide and fade durations are zero under reduced motion", async ({ page }) => {
    await openPage(page, "/", { width: 375 }, "light", true);
    await page.getByRole("button", { name: "Open menu" }).click();
    const popup = page.getByRole("dialog");
    await expect(popup).toBeVisible();
    const duration = await popup.evaluate((el) => getComputedStyle(el).transitionDuration);
    expect(duration.split(",").every((d) => parseFloat(d) === 0)).toBe(true);
  });
});
