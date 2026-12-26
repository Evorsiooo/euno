import { expect, test } from "@playwright/test";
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
    await expect(page.getByRole("slider", { name: "Crossfader, from deck A to deck B" })).toHaveAttribute("aria-valuenow", "100");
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
