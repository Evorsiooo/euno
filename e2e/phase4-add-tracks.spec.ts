import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { expect, test, type Page, type Route } from "@playwright/test";
import { openPage, THEMES } from "./uiHelpers";
import { signedIn } from "./sessionMock";

test.beforeEach(({ page }) => signedIn(page));

/**
 * Phase 4 step 2 part D: the Add tracks flow. The routes are answered by a small in-test server, but everything in the page is real:
 * the file picker input, the hash, the tag reading, the decoding and analysis in a module worker (this proves Vite bundles the
 * worker and that the browser can decode an mp3), the upload with progress, and the panel.
 */

const MP3 = readFileSync(new URL("./fixtures/night-drive.mp3", import.meta.url));
const BUCKET = "https://bucket.test/";
const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

type Seen = { starts: { files: { hash: string; bytes: number; kind: string }[] }[]; finishes: { items: Record<string, unknown>[] }[]; puts: { url: string; type: string; size: number }[] };
type Options = { start?: (hash: string) => Record<string, unknown>; bucket?: string };
type Received = { method: string; url: string; type: string; size: number };

/** A real bucket stand-in on a local port: it allows the browser's cross-origin PUT and counts the bytes it really received. */
async function startBucket(): Promise<{ url: string; received: Received[]; server: Server }> {
  const received: Received[] = [];
  const server = createServer((req, res) => {
    const cors = { "access-control-allow-origin": "*", "access-control-allow-methods": "PUT", "access-control-allow-headers": "content-type, if-none-match" };
    if (req.method === "OPTIONS") return void res.writeHead(204, cors).end();
    let size = 0;
    req.on("data", (chunk: Buffer) => void (size += chunk.length));
    req.on("end", () => {
      received.push({ method: req.method ?? "", url: req.url ?? "", type: req.headers["content-type"] ?? "", size });
      res.writeHead(200, cors).end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  return { url: `http://127.0.0.1:${port}/`, received, server };
}

async function serve(page: Page, options: Options = {}): Promise<Seen> {
  const seen: Seen = { starts: [], finishes: [], puts: [] };
  const added: { title: string }[] = [];
  await page.route("**/api/admin/settings/**", (route) => json(route, { ok: false }, 404));
  await page.route(`${BUCKET}**`, async (route) => {
    if (options.bucket !== undefined) return route.continue();
    const req = route.request();
    seen.puts.push({ url: req.url(), type: req.headers()["content-type"] ?? "", size: req.postDataBuffer()?.length ?? 0 });
    await route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*" }, body: "" });
  });
  await page.route("**/api/admin/library**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (req.method() === "GET") {
      return json(route, { ok: true, tracks: added.map((t, i) => ({ id: `00000000-0000-0000-0000-${String(i).padStart(12, "0")}`, title: t.title, artist: "", album: "", durationMs: 6000, cues: { startMs: null, introMs: null, outroMs: null, endMs: null }, isJingle: false, allowLoopMix: false })), next: null });
    }
    const body = JSON.parse(req.postData() ?? "{}") as never;
    if (path.endsWith("/upload/start")) {
      const start = body as Seen["starts"][number];
      seen.starts.push(start);
      return json(route, {
        ok: true,
        files: start.files.map((f) => options.start?.(f.hash) ?? { hash: f.hash, status: "upload", uploadId: "11111111-1111-1111-1111-111111111111", uploadUrl: `${options.bucket ?? BUCKET}${f.hash}`, contentType: "audio/mpeg" }),
      });
    }
    const finish = body as Seen["finishes"][number];
    seen.finishes.push(finish);
    for (const item of finish.items) added.push({ title: String(item.title) });
    return json(route, { ok: true, items: finish.items.map((i) => ({ uploadId: i.uploadId, status: "added", trackId: "t" })) });
  });
  return seen;
}

const choose = (page: Page, name = "night-drive.mp3", buffer: Buffer = MP3) => page.getByTestId("add-tracks-input").setInputFiles({ name, mimeType: "audio/mpeg", buffer });
const panel = (page: Page) => page.getByRole("region", { name: "Adding tracks" });

test.describe("add tracks", () => {
  test("prepares a real mp3 in the browser, uploads it and the track appears in the table", async ({ page }) => {
    const bucket = await startBucket();
    const seen = await serve(page, { bucket: bucket.url });
    await openPage(page, "/admin/library", { width: 1280, height: 800 }, "light");
    await expect(page.getByText("Your library is empty.")).toBeVisible();
    await choose(page);
    await expect(panel(page).getByText("Done", { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(panel(page)).toContainText("1 of 1 done");
    expect(seen.starts).toHaveLength(1);
    const file = seen.starts[0]?.files[0];
    expect(file).toMatchObject({ bytes: MP3.length, kind: "mp3" });
    expect(file?.hash).toMatch(/^[0-9a-f]{64}$/);
    // The bucket is a real local server, so this is the number of bytes that really arrived (the same in both browsers).
    expect(bucket.received).toEqual([{ method: "PUT", url: `/${file?.hash}`, type: "audio/mpeg", size: MP3.length }]);
    bucket.server.close();
    const item = seen.finishes[0]?.items[0] ?? {};
    expect(item).toMatchObject({ title: "Night Drive", artist: "Aya", album: "Roads", isJingle: false, allowLoopMix: false, camelotKey: "8A" });
    expect(item.energy as number).toBeGreaterThan(0);
    expect(item.durationMs as number).toBeGreaterThan(5_500);
    expect(item.durationMs as number).toBeLessThan(6_500);
    expect(Number.isInteger(item.durationMs)).toBe(true);
    for (const cue of Object.values(item.cues as Record<string, number | null>)) expect(cue === null || Number.isInteger(cue)).toBe(true);
    await expect(page.getByRole("row", { name: /Night Drive/ })).toBeVisible();
  });

  test("a file that is not audio fails in plain words and nothing is sent", async ({ page }) => {
    const seen = await serve(page);
    await openPage(page, "/admin/library", { width: 1280, height: 800 }, "light");
    await choose(page, "notes.mp3", Buffer.from("this is just text, not audio at all"));
    await expect(panel(page).getByText("Failed", { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(panel(page)).toContainText("File type not supported.");
    expect(seen.starts).toEqual([]);
  });

  test("a refused file shows the reason, Retry sends it again, Clear list empties the panel", async ({ page }) => {
    let refuse = true;
    const seen = await serve(page, { start: (hash) => (refuse ? { hash, status: "refused", reason: "storage_full" } : { hash, status: "exists" }) });
    await openPage(page, "/admin/library", { width: 1280, height: 800 }, "light");
    await choose(page);
    await expect(panel(page)).toContainText("Storage is full. Free space or add storage in Settings.");
    refuse = false;
    await panel(page).getByRole("button", { name: "Retry night-drive.mp3" }).click();
    await expect(panel(page)).toContainText("Already in the Library.");
    expect(seen.starts).toHaveLength(2);
    await panel(page).getByRole("button", { name: "Clear list" }).click();
    await expect(panel(page)).toHaveCount(0);
  });

  test("files dropped on the screen are added like chosen ones", async ({ page }) => {
    const seen = await serve(page);
    await openPage(page, "/admin/library", { width: 1280, height: 800 }, "light");
    const data = await page.evaluateHandle((bytes) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([new Uint8Array(bytes)], "night-drive.mp3", { type: "audio/mpeg" }));
      return transfer;
    }, [...MP3]);
    await page.getByRole("heading", { level: 1, name: "Library" }).dispatchEvent("drop", { dataTransfer: data });
    await expect(panel(page).getByText("Done", { exact: true })).toBeVisible({ timeout: 30_000 });
    expect(seen.finishes).toHaveLength(1);
  });
});

test("the screen says where to drop while files are held over it", async ({ page }) => {
  await serve(page);
  await openPage(page, "/admin/library", { width: 1280, height: 800 }, "light");
  const files = await page.evaluateHandle(() => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([new Uint8Array(4)], "song.mp3", { type: "audio/mpeg" }));
    return transfer;
  });
  const heading = page.getByRole("heading", { level: 1, name: "Library" });
  await expect(page.getByTestId("drop-overlay")).toHaveCount(0);
  await heading.dispatchEvent("dragover", { dataTransfer: files });
  await expect(page.getByTestId("drop-overlay")).toContainText("Drop to add tracks");
  await heading.dispatchEvent("dragleave", { dataTransfer: files });
  await expect(page.getByTestId("drop-overlay")).toHaveCount(0);
  // Over the menu too: dropping anywhere in the window adds, so the browser never opens the file instead.
  const menu = page.getByRole("link", { name: "Playlists" });
  await menu.dispatchEvent("dragover", { dataTransfer: files });
  await expect(page.getByTestId("drop-overlay")).toBeVisible();
  await menu.dispatchEvent("dragleave", { dataTransfer: files });
  await expect(page.getByTestId("drop-overlay")).toHaveCount(0);
  // Something dragged from the page itself (a picture) is not an upload.
  await heading.dispatchEvent("dragstart", { dataTransfer: files });
  await heading.dispatchEvent("dragover", { dataTransfer: files });
  await expect(page.getByTestId("drop-overlay")).toHaveCount(0);
  await heading.dispatchEvent("dragend", { dataTransfer: files });
  // Dragged text is not a file: nothing is offered.
  const text = await page.evaluateHandle(() => {
    const transfer = new DataTransfer();
    transfer.setData("text/plain", "words");
    return transfer;
  });
  await heading.dispatchEvent("dragover", { dataTransfer: text });
  await expect(page.getByTestId("drop-overlay")).toHaveCount(0);
});

test.describe("playlist file", () => {
  test("a playlist file added with its audio makes a playlist and reports what matched", async ({ page }) => {
    const seen = await serve(page);
    const calls: { path: string; body: Record<string, unknown> }[] = [];
    await page.route("**/api/admin/playlists/**", (route) => {
      const path = new URL(route.request().url()).pathname;
      calls.push({ path, body: JSON.parse(route.request().postData() ?? "{}") as Record<string, unknown> });
      return json(route, path.endsWith("/save") ? { ok: true, id: "22222222-2222-2222-2222-222222222222" } : { ok: true, added: 1 });
    });
    const order: string[] = [];
    page.on("request", (request) => order.push(`${request.method()} ${new URL(request.url()).pathname}`));
    await openPage(page, "/admin/library", { width: 1280, height: 800 }, "light");
    await page.getByTestId("add-tracks-input").setInputFiles([
      { name: "night-drive.mp3", mimeType: "audio/mpeg", buffer: MP3 },
      { name: "evening.m3u", mimeType: "audio/x-mpegurl", buffer: Buffer.from("#EXTM3U\nnight-drive.mp3\nmissing.mp3\n") },
    ]);
    await expect(panel(page)).toContainText('Made the playlist "evening" with 1 track.', { timeout: 30_000 });
    await expect(panel(page)).toContainText("Skipped 1 entry with no matching file: missing.mp3.");
    expect(seen.finishes).toHaveLength(1);
    expect(calls.map((c) => c.path)).toEqual(["/api/admin/playlists/save", "/api/admin/playlists/tracks/add"]);
    expect(calls[1]?.body).toEqual({ id: "22222222-2222-2222-2222-222222222222", trackIds: ["t"] });
    // The table is read again once the playlist exists, so its Playlists column is right.
    await expect.poll(() => order.lastIndexOf("GET /api/admin/library") > order.lastIndexOf("POST /api/admin/playlists/tracks/add")).toBe(true);
  });
});

test.describe("layout", () => {
  for (const theme of THEMES) {
    for (const width of [320, 375, 768, 1280]) {
      test(`the panel fits at ${width}px in ${theme} with a long file name and a failed file`, async ({ page }) => {
        await serve(page, { start: (hash) => ({ hash, status: "refused", reason: "busy" }) });
        await openPage(page, "/admin/library", { width, height: 800 }, theme);
        await choose(page, `${"Averyveryverylongfilenamewithoutanyspaces".repeat(3)}.mp3`);
        await expect(panel(page)).toContainText("Uploads are paused for now. Try again later.", { timeout: 30_000 });
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow).toBeLessThanOrEqual(0);
        await expect(panel(page).getByRole("button", { name: /^Retry Avery/ })).toBeVisible();
        await expect(page.getByRole("button", { name: "Add tracks" })).toBeVisible();
      });
    }
  }
});

test.describe("leaving while uploads run", () => {
  test("asks before going to another screen, not for a filter on this one", async ({ page }) => {
    await serve(page);
    // The upload links never come, so the file stays on its way.
    await page.route("**/api/admin/library/upload/start", () => undefined);
    await openPage(page, "/admin/library", { width: 1280, height: 800 }, "light");
    await choose(page);
    await expect(panel(page)).toContainText("0 of 1 done");
    await page.getByRole("tab", { name: "Jingles", exact: true }).click();
    await expect(page).toHaveURL(/jingle=yes/);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.getByRole("link", { name: "Playlists" }).click();
    const dialog = page.getByRole("dialog", { name: "Uploads are still running" });
    await expect(dialog).toContainText("Leave anyway?");
    await dialog.getByRole("button", { name: "Stay" }).click();
    await expect(page).toHaveURL(/\/admin\/library/);
    await page.goBack();
    await expect(page).toHaveURL(/\/admin\/library$/);
    await page.getByRole("link", { name: "Playlists" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Leave", exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/playlists/);
  });
});
