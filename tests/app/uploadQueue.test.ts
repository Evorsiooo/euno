import { describe, expect, it } from "vitest";
import { UploadQueue } from "../../app/features/library-upload/model/queue";
import type { FinishAnswer, FinishBody, PrepareResult, StartAnswer, StartFileBody, UploadApi } from "../../app/features/library-upload/model/types";

const hashOf = (name: string) => name.padEnd(64, "0");
const prepared = (name: string): PrepareResult => ({
  kind: "mp3",
  body: new Blob([name]),
  hash: hashOf(name),
  durationMs: 1000,
  title: name,
  artist: "",
  album: "",
  bpm: null,
  energy: null,
  camelotKey: null, beatOffsetMs: null,
  integratedLufs: null,
  cues: { startMs: null, introMs: null, outroMs: null, endMs: null },
});

interface Rig {
  queue: UploadQueue;
  starts: StartFileBody[][];
  finishes: FinishBody[][];
  puts: string[];
  added: { count: number };
}

function rig(opts: { batch?: number; start?: (f: StartFileBody) => StartAnswer; finish?: (i: FinishBody) => FinishAnswer; prepare?: (f: File) => Promise<PrepareResult>; put?: () => Promise<boolean>; startNull?: boolean } = {}): Rig {
  const starts: StartFileBody[][] = [];
  const finishes: FinishBody[][] = [];
  const puts: string[] = [];
  const added = { count: 0 };
  let n = 0;
  const api: UploadApi = {
    async start(files) {
      starts.push([...files]);
      if (opts.startNull) return null;
      return files.map((f) => opts.start?.(f) ?? { hash: f.hash, status: "upload", uploadId: `00000000-0000-0000-0000-${String(n++).padStart(12, "0")}`, uploadUrl: `https://bucket/${f.hash}`, contentType: "audio/mpeg" });
    },
    async finish(items) {
      finishes.push([...items]);
      return items.map((i) => opts.finish?.(i) ?? { uploadId: i.uploadId, status: "added", trackId: "t" });
    },
  };
  let ids = 0;
  const queue = new UploadQueue({
    prepare: opts.prepare ?? (async (file) => prepared(file.name)),
    api,
    put: async (url, _body, _type, _signal, onProgress) => {
      puts.push(url);
      onProgress(50);
      return opts.put ? opts.put() : true;
    },
    limits: () => ({ batch: opts.batch ?? 10, parallel: 2, requestSeconds: 60, stallSeconds: 60 }),
    newId: () => `row${ids++}`,
    onAdded: () => void (added.count += 1),
  });
  return { queue, starts, finishes, puts, added };
}

const files = (...names: string[]) => names.map((name) => new File(["x"], name));
const settle = async (queue: UploadQueue) => {
  for (let i = 0; i < 50 && queue.isBusy(); i += 1) await new Promise((r) => setTimeout(r, 0));
};
const states = (q: UploadQueue) => q.getSnapshot().map((r) => `${r.name}:${r.status}`);

describe("upload queue", () => {
  it("prepares, asks for links, sends the bytes and finishes, then tells the list to refresh", async () => {
    const r = rig();
    r.queue.add(files("a", "b"));
    await settle(r.queue);
    expect(states(r.queue)).toEqual(["a:done", "b:done"]);
    expect(r.starts).toHaveLength(1);
    expect(r.starts[0]?.map((f) => f.hash)).toEqual([hashOf("a"), hashOf("b")]);
    expect(r.puts).toHaveLength(2);
    expect(r.finishes[0]?.map((i) => i.title)).toEqual(["a", "b"]);
    expect(r.added.count).toBe(1);
  });

  it("works in rounds of the admin batch size", async () => {
    const r = rig({ batch: 2 });
    r.queue.add(files("a", "b", "c"));
    await settle(r.queue);
    expect(r.starts.map((s) => s.length)).toEqual([2, 1]);
  });

  it("marks a stored file done with no upload, and a refused file failed with plain words", async () => {
    const r = rig({
      start: (f) => (f.hash === hashOf("a") ? { hash: f.hash, status: "exists" } : { hash: f.hash, status: "refused", reason: "storage_full" }),
    });
    r.queue.add(files("a", "b"));
    await settle(r.queue);
    const [a, b] = r.queue.getSnapshot();
    expect(a).toMatchObject({ status: "done", message: "Already in the Library." });
    expect(b).toMatchObject({ status: "failed", message: "Storage is full. Free space or add storage in Settings." });
    expect(r.puts).toEqual([]);
    expect(r.finishes).toEqual([]);
    expect(r.added.count).toBe(0);
  });

  it("fails a file that cannot be prepared and still handles the others", async () => {
    const r = rig({ prepare: async (f) => (f.name === "bad" ? Promise.reject(new Error("x")) : prepared(f.name)) });
    r.queue.add(files("bad", "ok"));
    await settle(r.queue);
    expect(states(r.queue)).toEqual(["bad:failed", "ok:done"]);
    expect(r.queue.getSnapshot()[0]?.message).toBe("This file could not be used.");
  });

  it("fails every file when the start request fails, and Retry runs them again", async () => {
    const r = rig({ startNull: true });
    r.queue.add(files("a"));
    await settle(r.queue);
    expect(r.queue.getSnapshot()[0]).toMatchObject({ status: "failed", message: "Could not reach the station. Try again." });
    r.queue.retryAllFailed();
    await settle(r.queue);
    expect(r.starts).toHaveLength(2);
  });

  it("keeps prepared bytes for Retry, so the slow step is not repeated", async () => {
    let prepares = 0;
    let accept = false;
    const r = rig({ prepare: async (f) => (prepares++, prepared(f.name)), put: async () => accept });
    r.queue.add(files("a"));
    await settle(r.queue);
    expect(r.queue.getSnapshot()[0]).toMatchObject({ status: "failed", message: "The upload did not finish. Try again." });
    accept = true;
    r.queue.retry(r.queue.getSnapshot()[0]?.id ?? "");
    await settle(r.queue);
    expect(states(r.queue)).toEqual(["a:done"]);
    expect(prepares).toBe(1);
  });

  it("shows the server's reason when finishing is refused", async () => {
    const r = rig({ finish: (i) => ({ uploadId: i.uploadId, status: "failed", reason: "invalid" }) });
    r.queue.add(files("a"));
    await settle(r.queue);
    expect(r.queue.getSnapshot()[0]).toMatchObject({ status: "failed", message: "The track details were not accepted." });
    expect(r.added.count).toBe(0);
  });

  it("cancel stops what is not done; those files can be retried; clear removes finished rows", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const r = rig({ prepare: async (f) => (await gate, prepared(f.name)) });
    r.queue.add(files("a", "b"));
    expect(r.queue.isBusy()).toBe(true);
    r.queue.cancel();
    expect(states(r.queue)).toEqual(["a:failed", "b:failed"]);
    expect(r.queue.getSnapshot()[0]?.message).toBe("Cancelled.");
    release();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(r.starts).toEqual([]);
    r.queue.retryAllFailed();
    await settle(r.queue);
    expect(states(r.queue)).toEqual(["a:done", "b:done"]);
    r.queue.clearFinished();
    expect(r.queue.getSnapshot()).toEqual([]);
    expect(r.queue.isBusy()).toBe(false);
  });

  it("notifies subscribers and can be unsubscribed", async () => {
    const r = rig();
    let calls = 0;
    const off = r.queue.subscribe(() => void (calls += 1));
    r.queue.add(files("a"));
    await settle(r.queue);
    expect(calls).toBeGreaterThan(2);
    off();
    const before = calls;
    r.queue.clearFinished();
    expect(calls).toBe(before);
  });

  it("matches answers by position, so two files with the same bytes get their own answers", async () => {
    const dup = rigDuplicate();
    dup.queue.add(files("one", "two"));
    await settle(dup.queue);
    expect(states(dup.queue)).toEqual(["one:done", "two:failed"]);
    expect(dup.queue.getSnapshot()[1]?.message).toBe("This file was added twice in one go.");
    expect(dup.puts).toHaveLength(1);
    expect(dup.finishes[0]).toHaveLength(1);
  });

  it("a cancel while a request is running leaves no unhandled error, and later files still run", async () => {
    const unhandled: unknown[] = [];
    const listener = (reason: unknown) => void unhandled.push(reason);
    process.on("unhandledRejection", listener);
    let startCalls = 0;
    const api: UploadApi = {
      start: (items, signal) =>
        startCalls++ === 0
          ? new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(new DOMException("x", "AbortError"))))
          : Promise.resolve(items.map((f) => ({ hash: f.hash, status: "exists" as const }))),
      finish: async () => [],
    };
    const queue = new UploadQueue({ prepare: async (f) => prepared(f.name), api, put: async () => true, limits: () => ({ batch: 10, parallel: 2, requestSeconds: 60, stallSeconds: 60 }), newId: () => `r${Math.random()}` });
    queue.add(files("a"));
    await new Promise((r) => setTimeout(r, 5));
    queue.cancel();
    queue.add(files("b"));
    await settle(queue);
    await new Promise((r) => setTimeout(r, 5));
    process.off("unhandledRejection", listener);
    expect(unhandled).toEqual([]);
    expect(states(queue)).toEqual(["a:failed", "b:done"]);
  });

  it("uses plain words for each kind of preparation failure", async () => {
    const codes = ["unsupported", "too_long", "timeout", "unreadable", "other"];
    const r = rig({ prepare: async (f) => Promise.reject(Object.assign(new Error("x"), { code: f.name })) });
    r.queue.add(files(...codes));
    await settle(r.queue);
    expect(r.queue.getSnapshot().map((row) => row.message)).toEqual([
      "File type not supported.",
      "This track is too long.",
      "This track took too long to read. Try again.",
      "This file could not be read.",
      "This file could not be used.",
    ]);
  });
});

function rigDuplicate() {
  const puts: string[] = [];
  const finishes: FinishBody[][] = [];
  const api: UploadApi = {
    async start(items) {
      return items.map((f, i): StartAnswer => (i === 0 ? { hash: f.hash, status: "upload", uploadId: "11111111-1111-1111-1111-111111111111", uploadUrl: "https://bucket/x", contentType: "audio/mpeg" } : { hash: f.hash, status: "refused", reason: "duplicate" }));
    },
    async finish(items) {
      finishes.push([...items]);
      return items.map((i): FinishAnswer => ({ uploadId: i.uploadId, status: "added", trackId: "t" }));
    },
  };
  const queue = new UploadQueue({ prepare: async () => prepared("same"), api, put: async (url) => (puts.push(url), true), limits: () => ({ batch: 10, parallel: 2, requestSeconds: 60, stallSeconds: 60 }), newId: () => `r${puts.length}${Math.random()}` });
  return { queue, puts, finishes };
}

describe("a thousand files", () => {
  const files = Array.from({ length: 1_000 }, (_, n) => new File(["x"], `t${n}.mp3`));
  const ended = (queue: UploadQueue) => new Promise<void>((resolve) => {
    const look = () => (queue.isBusy() ? setTimeout(look, 5) : resolve());
    look();
  });
  it("goes through a few files per request, and adding them again sends nothing", async () => {
    const stored = new Set<string>();
    const t = rig({
      batch: 5,
      start: (f) => (stored.has(f.hash) ? { hash: f.hash, status: "exists" } : { hash: f.hash, status: "upload", uploadId: f.hash, uploadUrl: f.hash, contentType: "audio/mpeg" }),
    });
    t.queue.add(files);
    await ended(t.queue);
    expect(t.queue.getSnapshot().every((row) => row.status === "done")).toBe(true);
    expect([t.starts.length, t.finishes.length, t.puts.length]).toEqual([200, 200, 1_000]);
    for (const request of t.starts) for (const file of request) stored.add(file.hash);
    t.queue.add(files);
    await ended(t.queue);
    expect([t.finishes.length, t.puts.length]).toEqual([200, 1_000]);
  }, 30_000);
});
