import { expect, test, type Locator } from "@playwright/test";
import { fresh, goLive, open } from "./liveHelpers";
import { THEMES, WIDTHS } from "./uiHelpers";
import { signedIn } from "./sessionMock";

test.beforeEach(({ page }) => signedIn(page));

/** Phase 4 step 4: the DJ desk on the Live page. The server is answered by the test. */

test.describe("DJ desk", () => {
  test("loads a deck, plays it, moves the crossfader, and stops the deck on the way back to Simple", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const mock = fresh();
    await open(page, mock);
    await goLive(page);
    await page.getByRole("button", { name: "DJ desk", exact: true }).click();
    const deckA = page.getByRole("region", { name: "Deck A" });
    await expect(deckA).toContainText("Load a track");
    await page.getByRole("button", { name: "Load on deck A: Singer, Found song" }).click();
    await expect(deckA).toContainText("Found song");
    await deckA.getByRole("button", { name: "Play deck A" }).click();
    await expect(deckA.getByRole("button", { name: "Pause deck A" })).toBeVisible();
    await expect(deckA).toContainText(/0:0[2-9] played/);
    await page.getByRole("button", { name: "Deck B", exact: true }).click();
    await expect(page.getByRole("slider", { name: "Crossfader, from deck A to deck B" })).toHaveValue("100");
    await expect(page.getByRole("button", { name: "Load on deck A: Singer, Found song" })).toBeDisabled();
    const headphones = page.getByRole("region", { name: "Mixer" }).getByRole("button", { name: "Headphones only, deck A" });
    await headphones.click();
    await expect(headphones).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "Simple", exact: true }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Stop the decks" }).click();
    await expect(page.getByRole("region", { name: "Add music" })).toBeVisible();
    await expect.poll(() => mock.commands).toEqual(["broadcast.start", "deck.load", "deck.play", "crossfader.set", "deck.pause"]);
    expect(errors).toEqual([]);
  });

  test("takes the whole window, keeps what a show needs, and gives the menu back without touching the decks", async ({ page }) => {
    const mock = fresh();
    await open(page, mock);
    await goLive(page);
    const menu = page.locator("aside");
    await expect(menu).toBeVisible();
    await page.getByRole("button", { name: "DJ desk", exact: true }).click();
    await expect(menu).toBeHidden();
    // The desk's own look, not the site's: its own face on the console and on a dialog it opens.
    const face = (selector: string) => page.locator(selector).first().evaluate((node) => getComputedStyle(node).fontFamily);
    expect(await face("[data-desk]")).not.toContain("DM Sans");
    expect(await face("aside")).toContain("DM Sans");
    await page.getByRole("button", { name: "Shortcuts" }).click();
    expect(await page.getByRole("dialog").evaluate((node) => getComputedStyle(node).getPropertyValue("--font-sans"))).not.toContain("DM Sans");
    await page.getByRole("button", { name: "Close" }).click();
    for (const name of ["Mute", "Simple", "End broadcast", "Show menu"]) await expect(page.getByRole("button", { name, exact: true })).toBeInViewport();
    await expect(page.getByTestId("live-status")).toContainText("ON AIR");
    await page.getByRole("button", { name: "Show menu" }).click();
    await expect(menu).toBeVisible();
    await page.getByRole("button", { name: "Full window" }).click();
    await expect(menu).toBeHidden();
    expect(mock.commands).toEqual(["broadcast.start"]);
  });

  test("hot cues and a turned record each move the deck once, and the knobs answer the keyboard", async ({ page }) => {
    const mock = fresh();
    await open(page, mock);
    await goLive(page);
    await page.getByRole("button", { name: "DJ desk", exact: true }).click();
    await page.getByRole("button", { name: "Load on deck A: Singer, Found song" }).click();
    const deckA = page.getByRole("region", { name: "Deck A" });
    await deckA.getByRole("button", { name: "Set hot cue 1, deck A" }).click();
    await deckA.getByRole("button", { name: "Jump to hot cue 1, at 0:00, deck A" }).click();
    await expect.poll(() => mock.commands).toEqual(["broadcast.start", "deck.load", "deck.seek"]);

    const platter = deckA.locator("[data-platter]");
    await platter.scrollIntoViewIfNeeded();
    const box = (await platter.boundingBox())!;
    const [x, y, r] = [box.x + box.width / 2, box.y + box.height / 2, box.width * 0.4];
    await page.mouse.move(x + r, y);
    await page.mouse.down();
    // Three quarters of a turn, clockwise.
    for (let step = 1; step <= 9; step += 1) await page.mouse.move(x + r * Math.cos((step * Math.PI) / 6), y + r * Math.sin((step * Math.PI) / 6));
    expect(mock.commands).toHaveLength(3);
    await page.mouse.up();
    await expect.poll(() => mock.commands).toEqual(["broadcast.start", "deck.load", "deck.seek", "deck.seek"]);
    await expect(deckA).toContainText("0:01 played");

    const low = page.getByRole("slider", { name: "Low, A" });
    await low.focus();
    await page.keyboard.press("ArrowDown");
    await expect(low).toHaveAttribute("aria-valuetext", "-1 dB");
    await expect.poll(() => mock.commands.at(-1)).toBe("deck.eq");
  });

  test("tapping or resting on a playing record moves nothing", async ({ page }) => {
    const mock = fresh();
    await open(page, mock);
    await goLive(page);
    await page.getByRole("button", { name: "DJ desk", exact: true }).click();
    await page.getByRole("button", { name: "Load on deck A: Singer, Found song" }).click();
    const deckA = page.getByRole("region", { name: "Deck A" });
    await deckA.getByRole("button", { name: "Play deck A" }).click();
    const platter = deckA.locator("[data-platter]");
    await platter.click({ position: { x: 20, y: 60 } });
    await platter.click({ position: { x: 20, y: 60 }, delay: 600 });
    await expect(deckA).toContainText(/0:0[1-9] played/);
    expect(mock.commands).toEqual(["broadcast.start", "deck.load", "deck.play"]);
  });

  /**
   * A finger's events, made by hand so that every browser under test gets the same ones: down, up the screen, then the
   * `pointercancel` a browser sends when it takes the gesture for scrolling (which `touch-action: pan-y` lets it do).
   */
  async function finger(on: Locator, move: { x: number; y: number }, end: "pointercancel" | "pointerup", from?: { x: number; y: number }): Promise<void> {
    const box = (await on.boundingBox())!;
    const at = from ?? { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const event = (x: number, y: number) => ({ pointerType: "touch", pointerId: 7, button: 0, isPrimary: true, clientX: x, clientY: y });
    await on.dispatchEvent("pointerdown", event(at.x, at.y));
    for (let step = 1; step <= 5; step += 1) await on.dispatchEvent("pointermove", event(at.x + (move.x * step) / 5, at.y + (move.y * step) / 5));
    await on.dispatchEvent(end, event(at.x + move.x, at.y + move.y));
  }

  test("swiping down the desk on a phone changes nothing on air", async ({ page }) => {
    // A made-up pointer cannot be captured; the desk asks to, so the request is let pass.
    await page.addInitScript(() => (Element.prototype.setPointerCapture = () => undefined));
    const mock = fresh();
    await open(page, mock, 375);
    await goLive(page);
    await page.getByRole("button", { name: "DJ desk", exact: true }).click();
    await page.getByRole("button", { name: "Load on deck A: Singer, Found song" }).click();

    const platter = page.locator("[data-platter]").first();
    const overview = page.getByRole("slider", { name: "Position, deck A" }).locator("..");
    const knob = page.getByRole("slider", { name: "Mid, A" }).locator("..");
    const fader = page.getByRole("slider", { name: "Level, A" }).locator("..");
    for (const control of [platter, overview, knob]) {
      await expect(control).toHaveCSS("touch-action", "pan-y");
      await control.scrollIntoViewIfNeeded();
      await finger(control, { x: 0, y: -150 }, "pointercancel");
    }
    // A fader is swiped on its track, away from the cap: the cap is the one thing a finger is meant to drag.
    await fader.scrollIntoViewIfNeeded();
    const box = (await fader.boundingBox())!;
    await finger(fader, { x: 0, y: -100 }, "pointerup", { x: box.x + box.width / 2, y: box.y + box.height - 30 });
    // Longer than a fader's wait before it sends.
    await page.waitForTimeout(1_000);
    expect(mock.commands).toEqual(["broadcast.start", "deck.load"]);

    // The same made-up finger does move a knob when it goes sideways, so the swipes above did reach the desk.
    await knob.scrollIntoViewIfNeeded();
    await finger(knob, { x: -60, y: 0 }, "pointerup");
    await expect.poll(() => mock.commands.at(-1)).toBe("deck.eq");
  });

  for (const theme of THEMES) {
    for (const width of WIDTHS) {
      test(`the desk fits without sideways scrolling at ${width}px, ${theme}`, async ({ page }) => {
        await open(page, fresh(), width, theme);
        await goLive(page);
        await page.getByRole("button", { name: "DJ desk", exact: true }).click();
        await page.getByRole("button", { name: "Load on deck A: Singer, Found song" }).click();
        await page.getByRole("button", { name: "Load on deck B: Singer, Found song" }).click();
        await expect(page.getByRole("region", { name: "Deck B" })).toContainText("Found song");
        const overflow = await page.evaluate(() =>
          [document.documentElement, ...document.querySelectorAll("[data-workspace] section")].map((el) => el.scrollWidth - el.clientWidth).filter((by) => by > 0),
        );
        expect(overflow).toEqual([]);
      });
    }
  }
});
