import { expect, test } from "@playwright/test";
import { bar, configure } from "./playerPage";
import { openPage } from "./uiHelpers";
import { press } from "./press";

/** The level meter, the output picker and unplugged headphones. The browser's device list is stood in for. */

test("Now playing shows a level that moves with the sound, and an output picker only where one can be picked", async ({ page }) => {
  // A browser that has had a microphone permission names its outputs; this one says it has two.
  await page.addInitScript(() => {
    const outputs = [["default", "g1", "Default"], ["spk", "g1", "Desk speakers"], ["hp", "g2", "Headphones"]].map(([deviceId, groupId, label]) => ({ kind: "audiooutput", deviceId, groupId, label }));
    Object.defineProperty(navigator.mediaDevices, "enumerateDevices", { value: async () => outputs });
    const moved: string[] = [];
    (window as unknown as { moved: string[] }).moved = moved;
    Object.defineProperty(AudioContext.prototype, "setSinkId", { configurable: true, value: async (id: string) => void moved.push(id) });
  });
  await openPage(page, "/schedule", { width: 375 }, "light");
  await configure(page, true);
  await press(bar(page).getByRole("button", { name: "Play", exact: true }));
  await expect(bar(page)).toContainText("Auto-DJ");
  await press(bar(page).getByRole("button", { name: "Open now playing" }));
  const dialog = page.getByRole("dialog", { name: "Now playing" });
  await expect(dialog.getByRole("meter", { name: "Level" })).toBeVisible();
  await expect.poll(() => dialog.getByRole("meter", { name: "Level" }).getAttribute("aria-valuenow").then(Number)).toBeGreaterThan(0);
  const output = dialog.getByLabel("Output");
  await expect(output.locator("option")).toHaveText(["System default", "Desk speakers", "Headphones"]);
  await output.selectOption("hp");
  await expect.poll(() => page.evaluate(() => (window as unknown as { moved: string[] }).moved.at(-1))).toBe("hp");
  await press(dialog.getByRole("button", { name: "Pause", exact: true }));
  await expect(dialog.getByRole("meter", { name: "Level" })).toHaveAttribute("aria-valuenow", "0");
});

test("headphones pulled out pause the player", async ({ page }) => {
  await page.addInitScript(() => {
    const speakers = { kind: "audiooutput", deviceId: "spk", groupId: "g1", label: "Speakers" };
    let list = [{ kind: "audiooutput", deviceId: "default", groupId: "g2", label: "Default" }, speakers, { kind: "audiooutput", deviceId: "hp", groupId: "g2", label: "Headphones" }];
    // Held on to: WebKit can otherwise drop the object's page-side half, and the stand-in below with it.
    (window as unknown as { devices: MediaDevices }).devices = navigator.mediaDevices;
    Object.defineProperty(navigator.mediaDevices, "enumerateDevices", { value: async () => list });
    (window as unknown as { unplug: () => void }).unplug = () => {
      list = [{ ...list[0]!, groupId: "g1" }, speakers];
      navigator.mediaDevices.dispatchEvent(new Event("devicechange"));
    };
  });
  await openPage(page, "/schedule", { width: 375 }, "light");
  await configure(page, true);
  await press(bar(page).getByRole("button", { name: "Play", exact: true }));
  await expect(bar(page).getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  await expect(bar(page)).toContainText("Auto-DJ");
  await page.evaluate(() => (window as unknown as { unplug: () => void }).unplug());
  await expect(bar(page).getByRole("button", { name: "Play", exact: true })).toBeVisible();
});
