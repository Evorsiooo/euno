import { expect, test } from "@playwright/test";
import { installAudioContextChaosHook } from "./chaosHelpers";

interface RectBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const VIEWPORTS = [
  { width: 320, height: 568 },
  { width: 375, height: 812 },
  { width: 768, height: 1024 },
  { width: 1280, height: 720 },
] as const;

const STRESS_MODES = ["short", "long"] as const;

function boxesOverlap(a: RectBox, b: RectBox): boolean {
  const tolerance = 1;
  return (
    a.x < b.x + b.width - tolerance &&
    a.x + a.width > b.x + tolerance &&
    a.y < b.y + b.height - tolerance &&
    a.y + a.height > b.y + tolerance
  );
}

for (const viewport of VIEWPORTS) {
  for (const stress of STRESS_MODES) {
    test(`geometry & zero-overflow (${viewport.width}x${viewport.height}, stress=${stress})`, async ({
      page,
    }) => {
      const consoleErrors: string[] = [];
      const pageErrors: string[] = [];
      page.on("console", (msg) => {
        if (msg.type() === "error") {
          consoleErrors.push(msg.text());
        }
      });
      page.on("pageerror", (err) => {
        pageErrors.push(err.message);
      });

      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto(`/?stress=${stress}`);
      await expect(page.getByText(/Control plane synced/)).toBeVisible();

      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth);

      const layoutBoxes: RectBox[] = [];
      const inspectedLocators = [
        page.locator('[data-testid="shell-brand"]'),
        page.locator('[data-testid="station-title"]'),
        page.locator('[data-testid="station-tagline"]'),
        page.getByRole("button", { name: "Refresh" }),
      ];

      for (const locator of inspectedLocators) {
        const box = await locator.boundingBox();
        expect(box).not.toBeNull();
        if (box) {
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 1);
          layoutBoxes.push(box);
        }
      }

      const navButtons = page.locator('[data-testid^="nav-item-"]');
      const navCount = await navButtons.count();
      expect(navCount).toBe(2);

      for (let i = 0; i < navCount; i += 1) {
        const box = await navButtons.nth(i).boundingBox();
        expect(box).not.toBeNull();
        if (box) {
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 1);
          expect(box.height).toBeGreaterThanOrEqual(44);
          layoutBoxes.push(box);
        }
      }

      for (let i = 0; i < layoutBoxes.length; i += 1) {
        for (let j = i + 1; j < layoutBoxes.length; j += 1) {
          const boxA = layoutBoxes[i];
          const boxB = layoutBoxes[j];
          if (boxA && boxB) {
            expect(boxesOverlap(boxA, boxB)).toBe(false);
          }
        }
      }

      expect(consoleErrors).toEqual([]);
      expect(pageErrors).toEqual([]);
    });
  }
}

test("keyboard navigation reaches skip link, nav items, and retry/refresh actions", async ({
  page,
  browserName,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");
  await expect(page.getByText(/Control plane synced/)).toBeVisible();

  const skipLink = page.locator("a", { hasText: "Skip to content" });
  if (browserName === "chromium") {
    await page.keyboard.press("Tab");
    await expect(skipLink).toBeFocused();
  } else {
    // WebKit skips anchor elements on plain Tab by default unless Full Keyboard Access is active.
    await skipLink.focus();
    await expect(skipLink).toBeFocused();
  }

  await page.keyboard.press("Tab");
  await expect(page.getByTestId("nav-item-listen")).toBeFocused();

  await page.keyboard.press("Tab");
  await expect(page.getByTestId("nav-item-schedule")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("nav-item-schedule")).toHaveAttribute("aria-current", "page");
});

test("chaos: handles offline drop/recovery and interrupted AudioContext without crashing", async ({
  context,
  page,
}) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (err) => {
    pageErrors.push(err.message);
  });

  await installAudioContextChaosHook(page, "interrupted");
  await page.goto("/");
  await expect(page.getByText(/Control plane synced/)).toBeVisible();

  await context.setOffline(true);
  await page.getByRole("button", { name: "Refresh" }).click();
  await expect(page.getByText(/Unable to reach the station control plane/)).toBeVisible();

  await context.setOffline(false);
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByText(/Control plane synced/)).toBeVisible();
  expect(pageErrors).toEqual([]);
});
