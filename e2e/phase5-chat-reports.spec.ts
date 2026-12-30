import { expect, test, type Page, type Route } from "@playwright/test";
import { fresh, goLive, open as openStudio } from "./liveHelpers";
import { signedIn } from "./sessionMock";
import { openPage, THEMES, WIDTHS } from "./uiHelpers";
import { press } from "./press";

/** Phase 5: the chat and report screens. Every answer is the test's. */

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
const LONG = "Averyveryverylongmessagewithoutanyspacesatalltoseewrappinggwrappinggwrappingg";
const settings = (...enabled: string[]) => ({ ok: true, settings: { modules: { enabled }, homepage: { blocks: [], links: [] } } });
const modulesOn = (page: Page, ...enabled: string[]) => page.route("**/api/station-settings", (route) => json(route, settings(...enabled)));
const noSideways = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

type Message = { id: number; atUtcMs: number; name: string; text: string; staff: boolean };
const message = (id: number, name: string, text: string, staff = false): Message => ({ id, atUtcMs: 1_760_000_000_000 + id * 1_000, name, text, staff });
const chatAnswer = (messages: readonly Message[]) => ({ ok: true, messages, pollSeconds: 30, quietPollSeconds: 60, quietAfterLooks: 3, retryMaxSeconds: 60, retrySpreadPercent: 0, cacheSeconds: 0, nameMaxLength: 20, messageMaxLength: 80 });

/** A chat that keeps what is sent to it, and can be told to fail. */
async function chat(page: Page, start: Message[]) {
  const room = { messages: [...start], readStatus: 200, sendStatus: 200, sent: [] as Record<string, unknown>[], reads: 0 };
  await page.route("**/api/modules/chat/messages", (route) => {
    room.reads += 1;
    return json(route, room.readStatus === 200 ? chatAnswer(room.messages) : { ok: false }, room.readStatus);
  });
  await page.route("**/api/modules/chat/send", (route) => {
    const body = route.request().postDataJSON() as { name: string; text: string };
    room.sent.push(body);
    if (room.sendStatus !== 200) return json(route, { ok: false }, room.sendStatus);
    const added = message(room.messages.length + 10, body.name, body.text);
    room.messages.push(added);
    return json(route, { ok: true, message: added });
  });
  return room;
}

async function listenerChat(page: Page, start: Message[], width = 375, theme: "light" | "dark" = "light") {
  await modulesOn(page, "chat");
  const room = await chat(page, start);
  await openPage(page, "/", { width }, theme);
  const block = page.getByRole("region", { name: "Chat", exact: true });
  await block.scrollIntoViewIfNeeded();
  return { room, block };
}

test("chat: an empty room says so, and what is sent appears", async ({ page }) => {
  const { room, block } = await listenerChat(page, []);
  await expect(block.getByText("No messages yet.")).toBeVisible();
  await block.getByLabel("Your name").fill("Mina");
  await block.getByLabel("Message", { exact: true }).fill("Hello there");
  await block.getByRole("button", { name: "Send" }).click();
  await expect(block.getByRole("log", { name: "Chat messages" })).toContainText("Hello there");
  await expect(block.getByLabel("Message", { exact: true })).toHaveValue("");
  expect(room.sent).toHaveLength(1);
  await expect(block.getByLabel("Your name")).toHaveAttribute("maxlength", "20");
  await expect(block.getByLabel("Message", { exact: true })).toHaveAttribute("maxlength", "80");
});

for (const [status, words] of [[429, "Try again in a moment."], [403, "Your message was not sent."]] as const) {
  test(`chat: a ${status} keeps the typed words and says so plainly`, async ({ page }) => {
    const { room, block } = await listenerChat(page, []);
    room.sendStatus = status;
    await block.getByLabel("Your name").fill("Mina");
    await block.getByLabel("Message", { exact: true }).fill("Hello");
    await block.getByRole("button", { name: "Send" }).click();
    await expect(block.getByText(words)).toBeVisible();
    await expect(block.getByLabel("Message", { exact: true })).toHaveValue("Hello");
  });
}

test("chat: a room that cannot be read offers to try again", async ({ page }) => {
  await modulesOn(page, "chat");
  const room = await chat(page, [message(1, "Sam", "Back again", true)]);
  room.readStatus = 500;
  await openPage(page, "/", { width: 375 }, "light");
  const block = page.getByRole("region", { name: "Chat", exact: true });
  await block.scrollIntoViewIfNeeded();
  await expect(block.getByText("Could not load the chat")).toBeVisible();
  // It reads once as the block is made and once more as it comes on screen: both must have failed before it recovers.
  await expect.poll(() => room.reads).toBeGreaterThan(1);
  // Scrolled to and settled while it still fails: a scroll that takes the chat off screen and back reads it again.
  const again = block.getByRole("button", { name: "Try again" });
  await again.scrollIntoViewIfNeeded();
  await page.waitForLoadState("networkidle");
  room.readStatus = 200;
  await again.click();
  await expect(block.getByRole("log")).toContainText("Back again");
  await expect(block.getByText("DJ", { exact: true })).toBeVisible();
});

for (const theme of THEMES) {
  for (const width of WIDTHS) {
    test(`chat with a long unbroken message fits at ${width}px, ${theme}`, async ({ page }) => {
      const { block } = await listenerChat(page, [message(1, LONG.slice(0, 20), LONG)], width, theme);
      const log = block.getByRole("log");
      await expect(log).toContainText(LONG);
      await noSideways(page);
      // The log scrolls by itself, so a word that does not wrap would show there and not on the page.
      expect(await log.evaluate((box) => box.scrollWidth - box.clientWidth)).toBeLessThanOrEqual(0);
    });
  }
}

test("chat in the Studio: a DJ writes under their own name, deletes and mutes", async ({ page }) => {
  await signedIn(page, "dj");
  const mock = fresh();
  const changes: { path: string; body: unknown }[] = [];
  const room = await chat(page, [message(1, "Loud one", "First"), message(2, "Kind one", "Second")]);
  for (const action of ["delete", "mute"] as const) {
    await page.route(`**/api/modules/chat/${action}`, (route) => {
      const body = route.request().postDataJSON() as { id: number };
      changes.push({ path: action, body });
      room.messages = room.messages.filter((entry) => entry.id !== body.id);
      return json(route, { ok: true, removed: [body.id] });
    });
  }
  await openStudio(page, mock, 1280);
  // Registered after the desk's own stand-ins, so it answers first.
  await modulesOn(page, "chat");
  await page.reload();
  await goLive(page);
  const log = page.getByRole("log", { name: "Chat messages" });
  await log.scrollIntoViewIfNeeded();
  await expect(log).toContainText("First");
  await expect(page.getByLabel("Your name")).toHaveCount(0);
  await page.getByRole("button", { name: "Delete message from Loud one" }).click();
  await expect(log).not.toContainText("First");
  await page.getByRole("button", { name: "Mute Kind one" }).click();
  await expect(log).not.toBeVisible();
  expect(changes).toEqual([{ path: "delete", body: { id: 1 } }, { path: "mute", body: { id: 2 } }]);
});

type Report = { id: string; atUtcMs: number; reason: string; note: string; subject: string; done: boolean; muted: boolean };
const report = (id: string, over: Partial<Report> = {}): Report => ({ id, atUtcMs: 1_760_000_000_000, reason: "sound", note: "It crackles", subject: "Night Drive by Band", done: false, muted: false, ...over });

/** The Listeners page with reports and the chat's muted list. */
async function listeners(page: Page, start: Report[], muted: { id: string; name: string; atUtcMs: number }[] = [], width = 1280, theme: "light" | "dark" = "light") {
  const station = { reports: [...start], muted: [...muted], fail: false };
  await signedIn(page);
  await modulesOn(page, "reports", "chat");
  await page.route("**/api/modules/reports/list**", (route) => {
    const done = new URL(route.request().url()).searchParams.get("done") === "1";
    return json(route, station.fail ? { ok: false } : { ok: true, reports: station.reports.filter((row) => row.done === done), next: null }, station.fail ? 500 : 200);
  });
  await page.route("**/api/modules/reports/done", (route) => {
    const body = route.request().postDataJSON() as { id: string; done: boolean };
    station.reports = station.reports.map((row) => (row.id === body.id ? { ...row, done: body.done } : row));
    return json(route, { ok: true });
  });
  await page.route("**/api/modules/reports/mute", (route) => {
    const body = route.request().postDataJSON() as { id: string; muted: boolean };
    station.reports = station.reports.map((row) => (row.id === body.id ? { ...row, muted: body.muted } : row));
    return json(route, { ok: true });
  });
  await page.route("**/api/modules/chat/muted", (route) => json(route, { ok: true, muted: station.muted }));
  await page.route("**/api/modules/chat/unmute", (route) => {
    const body = route.request().postDataJSON() as { id: string };
    station.muted = station.muted.filter((person) => person.id !== body.id);
    return json(route, { ok: true });
  });
  await openPage(page, "/admin/listeners", { width }, theme);
  return station;
}

test("reports: an admin marks one done, mutes its sender and unmutes someone in chat", async ({ page }) => {
  await listeners(page, [report("r1")], [{ id: "m1", name: "Loud one", atUtcMs: 1_760_000_000_000 }]);
  await expect(page.getByText("It crackles")).toBeVisible();
  await page.getByRole("button", { name: "Mute sender" }).click();
  await expect(page.getByText("Sender muted")).toBeVisible();
  await page.getByRole("button", { name: "Mark done" }).click();
  await expect(page.getByText("No reports")).toBeVisible();
  await page.getByRole("tab", { name: "Done" }).click();
  await expect(page.getByText("It crackles")).toBeVisible();
  await page.getByRole("button", { name: "Unmute Loud one" }).click();
  await expect(page.getByText("Nobody is muted")).toBeVisible();
});

test("reports: a list that cannot be read offers to try again", async ({ page }) => {
  const station = await listeners(page, [report("r1")]);
  await expect(page.getByText("It crackles")).toBeVisible();
  station.fail = true;
  await page.getByRole("tab", { name: "Done" }).click();
  await expect(page.getByText("Could not load the reports")).toBeVisible();
  station.fail = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("No reports")).toBeVisible();
});

for (const theme of THEMES) {
  for (const width of WIDTHS) {
    test(`reports with long unbroken words fit at ${width}px, ${theme}`, async ({ page }) => {
      await listeners(page, [report("r1", { note: LONG, subject: LONG })], [{ id: "m1", name: LONG.slice(0, 40), atUtcMs: 1 }], width, theme);
      await expect(page.getByText("Sender muted")).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Mark done" })).toBeVisible();
      await expect(page.getByText(LONG.slice(0, 40), { exact: true })).toBeVisible();
      await noSideways(page);
    });
  }
}

test("a listener reports a problem from Now playing, and is told when it did not go", async ({ page }) => {
  await modulesOn(page, "reports");
  const sent: Record<string, unknown>[] = [];
  let status = 500;
  await page.route("**/api/modules/reports/send", (route) => {
    sent.push(route.request().postDataJSON() as Record<string, unknown>);
    return json(route, { ok: status === 200 }, status);
  });
  await openPage(page, "/schedule", { width: 375 }, "light");
  await press(page.getByRole("button", { name: "Open now playing" }));
  const dialog = page.getByRole("dialog", { name: "Now playing" });
  await dialog.getByRole("button", { name: "Report a problem" }).click();
  await dialog.getByLabel("What is wrong").selectOption("mix");
  await dialog.getByLabel("Note (optional)").fill("Too quiet");
  await dialog.getByRole("button", { name: "Send report" }).click();
  await expect(dialog.getByText("Your report was not sent. Try again.")).toBeVisible();
  status = 200;
  await dialog.getByRole("button", { name: "Send report" }).click();
  await expect(dialog.getByText("Thank you. The station has your report.")).toBeVisible();
  expect(sent.at(-1)).toMatchObject({ reason: "mix", note: "Too quiet", replayId: null });
  await noSideways(page);
});
