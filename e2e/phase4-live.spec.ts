import { expect, test, type Page } from "@playwright/test";
import { fresh, goLive, json, onAir, open } from "./liveHelpers";
import { THEMES, WIDTHS } from "./uiHelpers";
import { signedIn } from "./sessionMock";

test.beforeEach(({ page }) => signedIn(page));

/** Phase 4 step 4: the Studio's Live page and the On air bar. The server is answered by the test. */

test.describe("Live page", () => {
  test("goes live after the question, keeps the show across pages, and ends it after asking", async ({ page }) => {
    const mock = fresh({ role: "admin" });
    await open(page, mock);
    await page.getByRole("button", { name: "Go live" }).click();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    expect(mock.commands).toEqual([]);
    await goLive(page);
    await expect(page.getByText("OFF AIR")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Return to Studio" })).toHaveCount(0);

    await page.getByRole("link", { name: "Audio check" }).first().click();
    await page.getByRole("link", { name: "Return to Studio" }).click();
    await expect(page).toHaveURL(/\/studio$/);

    await page.getByRole("button", { name: "End broadcast" }).click();
    await page.getByRole("button", { name: "Keep broadcasting" }).click();
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    expect(mock.commands).toEqual(["broadcast.start"]);
    await page.getByRole("button", { name: "End broadcast" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "End broadcast" }).click();
    await expect(page.getByText("OFF AIR")).toBeVisible();
    await expect(onAir(page)).toHaveCount(0);
    expect(mock.commands).toEqual(["broadcast.start", "broadcast.end"]);
  });

  test("mutes and unmutes, and says when voice is not available", async ({ page }) => {
    await open(page, fresh());
    await goLive(page);
    await expect(page.getByText("Live voice is not available. Listeners hear music.")).toBeVisible();
    await page.getByRole("button", { name: "Mute", exact: true }).click();
    await expect(onAir(page)).toContainText("Muted");
    await page.getByRole("button", { name: "Unmute" }).click();
    await expect(onAir(page)).toContainText("Voice off");
  });

  test("does not go live when the microphone is refused", async ({ page }) => {
    const mock = fresh();
    await open(page, mock);
    await page.evaluate(() => window.localStorage.setItem("no-mic", "1"));
    await page.getByRole("button", { name: "Go live" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Go live" }).click();
    await expect(page.getByText("Microphone access is off. Allow it in your browser, then try again.")).toBeVisible();
    await expect(onAir(page)).toHaveCount(0);
    expect(mock.commands).toEqual([]);
  });

  test("carries on after a reload", async ({ page }) => {
    const mock = fresh();
    await open(page, mock);
    await goLive(page);
    await page.reload();
    await expect(onAir(page)).toBeVisible();
    expect(mock.commands).toEqual(["broadcast.start"]);
  });

  test("says the connection is lost, then that the show ended", async ({ page }) => {
    const mock = fresh();
    await open(page, mock);
    await goLive(page);
    mock.renewStatus = 503;
    await expect(page.getByText(/Connection lost\. Returning in 0:0\d/)).toBeVisible();
    await expect(page.getByText("Your broadcast ended. Back on Auto-DJ.")).toBeVisible({ timeout: 10_000 });
  });

  test("says on other pages that the show ended", async ({ page }) => {
    const mock = fresh();
    await open(page, mock);
    await goLive(page);
    await page.getByRole("link", { name: "Audio check" }).first().click();
    mock.renewStatus = 409;
    await expect(page.getByText("Your broadcast ended. Back on Auto-DJ.")).toBeVisible({ timeout: 10_000 });
    await page.getByRole("button", { name: "Dismiss" }).click();
    await expect(onAir(page)).toHaveCount(0);
  });

  test("keeps the column headings below both bars when a list is scrolled on air", async ({ page }) => {
    const cues = { startMs: 0, introMs: null, outroMs: null, endMs: null };
    const tracks = Array.from({ length: 60 }, (_, i) => ({ id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, title: `Track ${i}`, artist: "A", album: "B", durationMs: 1000, cues, isJingle: false, allowLoopMix: false }));
    await page.route("**/api/admin/library**", (route) => json(route, 200, { ok: true, tracks, next: null }));
    const mock = fresh({ role: "admin" });
    await open(page, mock);
    await goLive(page);
    await page.getByRole("link", { name: "Admin" }).click();
    await page.getByRole("link", { name: "Library" }).click();
    await expect(page.getByText("Track 59")).toBeAttached();
    await page.mouse.wheel(0, 1500);
    const top = async (selector: string) => (await page.locator(selector).first().boundingBox())!;
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(500);
    const bar = await top("main header");
    expect((await top("main thead")).y).toBeGreaterThanOrEqual(bar.y + bar.height - 1);
  });

  test("a DJ is told another DJ is live", async ({ page }) => {
    await open(page, fresh({ heldBy: "alex" }));
    await page.getByRole("button", { name: "Go live" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Go live" }).click();
    await expect(page.getByText("Another DJ is live. Ask them to finish, or ask an admin.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Take over" })).toHaveCount(0);
  });

  test("an admin can take over, after being asked with the DJ's name", async ({ page }) => {
    const mock = fresh({ role: "admin", heldBy: "alex" });
    await open(page, mock);
    await page.getByRole("button", { name: "Go live" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Go live" }).click();
    await page.getByRole("button", { name: "Take over" }).click();
    await expect(page.getByText("Take over from alex?")).toBeVisible();
    await page.getByRole("alertdialog").getByRole("button", { name: "Take over" }).click();
    await expect(onAir(page)).toBeVisible();
    expect(mock.releases).toEqual([{ channelId: "default", force: true }]);
  });
});

test.describe("Audio check", () => {
  const asked = (page: Page) => page.evaluate(() => (JSON.parse(window.localStorage.getItem("asked-mic") ?? "{}") as { audio: Record<string, unknown> }).audio);

  test("remembers the input and what it carries, and going live uses them", async ({ page }) => {
    await open(page, fresh());
    await page.getByRole("link", { name: "Audio check" }).first().click();
    await expect(page.getByText("Say something to check the level.")).toBeVisible();
    await page.getByLabel("Input").selectOption("line");
    await expect(page.getByRole("button", { name: "Looks good, continue" })).toBeEnabled();
    await expect(page.getByLabel("Input")).toHaveValue("line");
    await page.getByLabel("What it carries").selectOption("music");
    await page.getByRole("button", { name: "Looks good, continue" }).click();
    await expect(page).toHaveURL(/\/studio$/);
    await goLive(page);
    expect(await asked(page)).toEqual({ deviceId: { exact: "line" }, echoCancellation: false, noiseSuppression: false, autoGainControl: false });
  });

  test("does not open the microphone a second time during a show", async ({ page }) => {
    await open(page, fresh());
    await goLive(page);
    await page.getByRole("link", { name: "Audio check" }).first().click();
    await expect(page.getByText("Check your microphone before a show, not during one.")).toBeVisible();
    await expect(page.getByLabel("Input")).toHaveCount(0);
  });

  test("says when the microphone is refused, and tries again", async ({ page }) => {
    await open(page, fresh());
    await page.evaluate(() => window.localStorage.setItem("no-mic", "1"));
    await page.getByRole("link", { name: "Audio check" }).first().click();
    await expect(page.getByText("Allow it in your browser, then try again.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Looks good, continue" })).toBeDisabled();
    await page.evaluate(() => window.localStorage.removeItem("no-mic"));
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByRole("button", { name: "Looks good, continue" })).toBeEnabled();
  });

  for (const width of WIDTHS) {
    for (const theme of THEMES) {
      test(`no sideways scroll at ${width}px, ${theme}`, async ({ page }) => {
        await open(page, fresh(), width, theme);
        await page.goto("/studio/audio-check");
        await expect(page.getByRole("button", { name: "Looks good, continue" })).toBeEnabled();
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      });
    }
  }
});

test.describe("Live layout", () => {
  for (const width of WIDTHS) {
    for (const theme of THEMES) {
      test(`no sideways scroll, off and on air, at ${width}px, ${theme}`, async ({ page }) => {
        const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        await open(page, fresh(), width, theme);
        expect(await overflow()).toBeLessThanOrEqual(0);
        await goLive(page);
        expect(await overflow()).toBeLessThanOrEqual(0);
      });
    }
  }
});

test.describe("Queue", () => {
  test("names the next step when nothing is queued and there are no jingles", async ({ page }) => {
    await open(page, fresh({ role: "admin", bare: true }));
    await goLive(page);
    await page.getByRole("button", { name: "Add track" }).click();
    await expect(page.getByRole("searchbox", { name: "Search the Library" })).toBeFocused();
    await expect(page.getByRole("link", { name: "Open the Library" })).toHaveAttribute("href", "/admin/library");
  });

  test("offers Mute in the page bar as soon as the card's own is under the column's head", async ({ page }) => {
    await open(page, fresh());
    await page.setViewportSize({ width: 1280, height: 500 });
    await goLive(page);
    const column = page.getByRole("region", { name: "On air" });
    const bar = page.locator("main header").getByRole("button", { name: "Mute" });
    await expect(bar).toHaveCount(0);
    await column.hover();
    // Just far enough for the head to cover the card's button, then to the bottom of the column.
    const head = (await column.getByRole("heading", { name: "On air" }).boundingBox())!;
    const card = (await column.getByRole("button", { name: "Mute" }).boundingBox())!;
    for (const distance of [card.y + card.height - (head.y + head.height), 2000]) {
      await page.mouse.wheel(0, distance);
      await expect(bar).toBeInViewport();
    }
    await page.mouse.wheel(0, -4000);
    await expect(bar).toHaveCount(0);
  });

  test("keeps Mute on the DJ's card, and in the page bar once the card is scrolled away", async ({ page }) => {
    await open(page, fresh(), 320);
    await goLive(page);
    const mute = page.getByRole("button", { name: "Mute", exact: true });
    await expect(page.getByRole("region", { name: "On air" }).getByRole("button", { name: "Mute" })).toBeVisible();
    await expect(mute).toHaveCount(1);
    // A mic button beside the name, not a line of its own under it.
    const card = page.getByRole("region", { name: "On air" });
    const button = (await mute.boundingBox())!;
    const name = (await card.getByText("You · ").boundingBox())!;
    expect(button.x).toBeGreaterThan(name.x);
    expect(button.y).toBeLessThan(name.y + name.height);
    expect(button.width).toBeLessThanOrEqual(60);
    await page.mouse.wheel(0, 2000);
    await expect(page.locator("main header").getByRole("button", { name: "Mute" })).toBeInViewport();
    // Far from End broadcast, so one is not pressed for the other.
    const moved = (await page.locator("main header").getByRole("button", { name: "Mute" }).boundingBox())!;
    const end = (await page.getByRole("button", { name: "End broadcast" }).boundingBox())!;
    expect(end.x - (moved.x + moved.width)).toBeGreaterThanOrEqual(48);
    await page.mouse.wheel(0, -4000);
    await expect(page.locator("main header").getByRole("button", { name: "Mute" })).toHaveCount(0);
  });

  for (const width of [375, 1280]) {
    test(`keeps each song's buttons beside it at ${width}px`, async ({ page }) => {
      await open(page, fresh(), width);
      await goLive(page);
      const row = page.getByRole("list", { name: "Up next" }).getByRole("listitem").last();
      const title = (await row.getByText("Second up", { exact: true }).boundingBox())!;
      const remove = (await row.getByRole("button", { name: /^Remove:/ }).boundingBox())!;
      expect(remove.y).toBeLessThan(title.y + title.height);
    });
  }

  for (const [width, height] of [[768, 1024], [1024, 700], [1280, 800]] as const) {
    test(`keeps what is playing on screen at ${width} by ${height}`, async ({ page }) => {
      await open(page, fresh(), width);
      await page.setViewportSize({ width, height });
      await goLive(page);
      await expect(page.getByRole("button", { name: "Skip" })).toBeInViewport({ ratio: 1 });
      await expect(page.getByRole("list", { name: "Up next" }).getByRole("listitem").first()).toBeInViewport();
    });
  }

  test("shows what is on and next, and sends skip, move, remove and add", async ({ page }) => {
    const mock = fresh();
    await open(page, mock);
    await goLive(page);
    await expect(page.getByText("On now", { exact: true }).first()).toBeVisible();
    await expect(page.getByText(/^\d:\d\d left$/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Move up: Band, First up" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Move down: Band, Second up" })).toBeDisabled();
    await page.getByRole("button", { name: "Skip" }).click();
    await page.getByRole("button", { name: "Move down: Band, First up" }).click();
    await page.getByRole("button", { name: "Remove: Band, Second up" }).click();
    await page.getByRole("button", { name: "Play next: Band, Second up" }).click();
    await page.getByRole("list", { name: "Up next" }).getByText("Second up", { exact: true }).dragTo(page.getByRole("list", { name: "Up next" }).getByText("First up", { exact: true }));
    await page.getByRole("searchbox", { name: "Search the Library" }).fill("found");
    await page.getByRole("button", { name: "Play next: Singer, Found song" }).click();
    await expect(page.getByText('Added "Found song".')).toBeVisible();
    await expect.poll(() => mock.commands.slice(1)).toEqual(["autodj.skip", "autodj.move", "autodj.remove", "autodj.move", "autodj.move", "autodj.queue"]);
  });

  test("pauses the music and resumes it", async ({ page }) => {
    const mock = fresh();
    await open(page, mock);
    await goLive(page);
    await page.getByRole("button", { name: "Pause music" }).click();
    await expect(page.getByText("Music paused")).toBeVisible();
    await expect(page.getByRole("button", { name: "Skip" })).toBeDisabled();
    await page.getByRole("button", { name: "Resume music" }).click();
    await expect(page.getByText("Now playing")).toBeVisible();
    expect(mock.commands.slice(1)).toEqual(["autodj.pause", "autodj.resume"]);
  });

  test("plays a jingle pad and lets the DJ change what is on it", async ({ page }) => {
    const mock = fresh();
    await open(page, mock);
    await goLive(page);
    const pads = page.getByRole("list", { name: "Jingle pads" });
    await expect(pads.getByRole("button", { name: "Station ident" })).toBeVisible();
    await expect(pads.getByRole("button", { name: "Empty" }).first()).toBeDisabled();
    // With no live voice the pads arrive late, so the panel must not also say listeners hear them at once.
    await expect(page.getByText("Without live voice, listeners hear the pads a few seconds late.")).toBeVisible();
    await expect(page.getByText("Listeners hear a jingle as you press it.")).toHaveCount(0);
    await pads.getByRole("button", { name: "Weather" }).click();
    await expect(pads.getByText("Playing")).toBeVisible();
    await expect.poll(() => mock.commands.slice(1)).toEqual(["soundboard.trigger"]);
    await expect(pads.getByText("Playing")).toHaveCount(0);
    await page.getByRole("button", { name: "Change pads" }).click();
    await page.getByLabel("Pad 1", { exact: true }).selectOption({ label: "Weather" });
    await page.getByRole("button", { name: "Done" }).click();
    await expect(pads.getByRole("listitem").first()).toHaveText("Weather");
  });

  for (const theme of THEMES) {
    for (const width of WIDTHS) {
      test(`fits at ${width}px in ${theme}`, async ({ page }) => {
        await open(page, fresh(), width, theme);
        await goLive(page);
        await expect(page.getByText("First up", { exact: true })).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
      });
    }
  }
});
