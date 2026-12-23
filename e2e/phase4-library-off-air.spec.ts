import { expect, test, type Page } from "@playwright/test";
import { fresh, id, json, open, row, tracks } from "./libraryMocks";
import { signedIn } from "./sessionMock";
import { measureBoxes, measureWidth, THEMES, WIDTHS } from "./uiHelpers";

/** The Library with a track that was taken off the air (ux-spec 5.2). */

test.beforeEach(({ page }) => signedIn(page));

test.describe("a track that is off the air", () => {
  const offAir = () => fresh({ list: tracks().map((t) => (t.title === "Morning" ? { ...t, blocked: true } : t)) });
  const pane = async (page: Page) => {
    await row(page, "Morning").getByRole("button", { name: "Edit Morning" }).click();
    return page.getByRole("region", { name: "Edit track" });
  };

  test("can be put back, after asking, when the Legal module is not on", async ({ page }) => {
    const mock = offAir();
    await open(page, mock);
    const region = await pane(page);
    await region.getByRole("button", { name: "Put back on the air" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Keep it off" }).click();
    expect(mock.posts).toEqual([]);
    await region.getByRole("button", { name: "Put back on the air" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Put back on the air" }).click();
    await expect(region.getByText("Back on the air.")).toBeVisible();
    await expect(region.getByRole("button", { name: "Put back on the air" })).toHaveCount(0);
    await expect(row(page, "Morning")).not.toContainText("Off air");
    expect(mock.posts).toEqual([{ path: "/api/admin/library/restore", body: { id: id(1) } }]);
  });

  test("stays off and can be tried again when that fails", async ({ page }) => {
    const mock = offAir();
    await open(page, mock);
    const region = await pane(page);
    mock.fail = { status: 503, code: "SERVICE_UNAVAILABLE" };
    await region.getByRole("button", { name: "Put back on the air" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Put back on the air" }).click();
    await expect(region.getByRole("alert")).toContainText("Try again");
    await expect(region.getByRole("button", { name: "Put back on the air" })).toBeEnabled();
  });

  test("is left to the Legal module while that is on", async ({ page }) => {
    await page.route("**/api/station-settings", (route) => json(route, 200, { ok: true, settings: { modules: { enabled: ["analytics", "compliance"] } } }));
    await page.route("**/api/modules/compliance/**", (route) => json(route, 200, { ok: true, blocked: true, isrc: "", label: "" }));
    await open(page, offAir());
    const region = await pane(page);
    await expect(region.getByText("The Legal module puts it back.", { exact: false })).toBeVisible();
    // Only the Legal module's own button.
    await expect(region.getByRole("button", { name: "Put back on the air" })).toHaveCount(1);
  });

  for (const width of WIDTHS) {
    for (const theme of THEMES) {
      test(`fits at ${width}px, ${theme}`, async ({ page }) => {
        await open(page, offAir(), width, theme);
        const region = await pane(page);
        await expect(region.getByRole("button", { name: "Put back on the air" })).toBeVisible();
        expect((await measureWidth(page)).overflowing).toEqual([]);
        expect(await measureBoxes(page)).toEqual([]);
      });
    }
  }
});
