import { describe, expect, it } from "vitest";
import { DEFAULT_PREPARE_ANALYSIS_OPTIONS, type PrepareAnalysis } from "../../core";
import { createPreparePool } from "../../app/features/library-upload/model/prepare/pool";
import {
  PrepareError,
  type PrepareSettings,
  type WorkerLike,
  type WorkerReply,
  type WorkerRequest,
} from "../../app/features/library-upload/model/prepare/types";

const SETTINGS: PrepareSettings = {
  ...DEFAULT_PREPARE_ANALYSIS_OPTIONS,
  parallelJobs: 2,
  jobTimeoutSeconds: 60,
  maxTrackSeconds: 600,
  decodeSampleRate: 44_100, convertBitrateKbps: 192,
};
const ANALYSIS: PrepareAnalysis = {
  durationMs: 1000,
  bpm: 120,
  bpmConfidence: 0.5,
  beatOffsetMs: 0,
  energy: 0.5,
  camelotKey: null,
  integratedLufs: -14,
  truePeakDb: -1,
  cues: { startMs: 0, introMs: 0, outroMs: 1000, endMs: 1000 },
};
const decoded = (seconds = 1) => ({ sampleRate: 100, channels: [new Float32Array(seconds * 100)] });

class FakeWorker implements WorkerLike {
  onmessage: WorkerLike["onmessage"] = null;
  onerror: WorkerLike["onerror"] = null;
  onmessageerror: WorkerLike["onmessageerror"] = null;
  terminated = false;
  sent: WorkerRequest | null = null;
  postMessage(message: WorkerRequest): void {
    this.sent = message;
  }
  terminate(): void {
    this.terminated = true;
  }
  reply(data: WorkerReply): void {
    this.onmessage?.({ data });
  }
}

function rig(settings: Partial<PrepareSettings> = {}, cores = 4, decode: () => Promise<ReturnType<typeof decoded>> = async () => decoded()) {
  const workers: FakeWorker[] = [];
  const timers: { run: () => void; ms: number; live: boolean }[] = [];
  const pool = createPreparePool({
    settings: () => ({ ...SETTINGS, ...settings }),
    makeWorker: () => {
      const w = new FakeWorker();
      workers.push(w);
      return w;
    },
    decode,
    cores,
    setTimer: (run, ms) => {
      const t = { run, ms, live: true };
      timers.push(t);
      return t;
    },
    clearTimer: (id) => {
      (id as { live: boolean }).live = false;
    },
  });
  return { pool, workers, timers };
}
const file = () => new Blob([new Uint8Array(4)]);
const tick = () => new Promise((r) => setTimeout(r, 0));
const code = async (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => "ok",
    (e: unknown) => (e instanceof PrepareError ? e.code : "other"),
  );

describe("prepare pool", () => {
  it("uses the bytes it is given instead of reading the file again", async () => {
    const { pool, workers } = rig();
    const held = file();
    held.arrayBuffer = () => Promise.reject(new Error("read again"));
    const done = pool.analyze(held, new AbortController().signal, new ArrayBuffer(4));
    await tick();
    workers[0]?.reply({ ok: true, analysis: ANALYSIS });
    expect(await done).toEqual(ANALYSIS);
  });
  it("decodes, sends the channels to a worker with the analysis numbers only, and returns its answer", async () => {
    const { pool, workers } = rig();
    const done = pool.analyze(file(), new AbortController().signal);
    await tick();
    expect(workers).toHaveLength(1);
    const sent = workers[0]?.sent;
    expect(sent?.sampleRate).toBe(100);
    expect(Object.keys(sent?.options ?? {}).sort()).toEqual(Object.keys(DEFAULT_PREPARE_ANALYSIS_OPTIONS).sort());
    workers[0]?.reply({ ok: true, analysis: ANALYSIS });
    expect(await done).toEqual(ANALYSIS);
    expect(workers[0]?.terminated).toBe(true);
  });

  it("runs at most min(setting, cores) jobs at once and starts the next when one ends", async () => {
    const { pool, workers } = rig({ parallelJobs: 3 }, 2);
    const jobs = [1, 2, 3].map(() => pool.analyze(file(), new AbortController().signal));
    await tick();
    expect(workers).toHaveLength(2);
    workers[0]?.reply({ ok: true, analysis: ANALYSIS });
    await tick();
    expect(workers).toHaveLength(3);
    workers[1]?.reply({ ok: true, analysis: ANALYSIS });
    workers[2]?.reply({ ok: true, analysis: ANALYSIS });
    await Promise.all(jobs);
  });

  it("gives generic codes: unreadable audio, a track that is too long, a worker that fails or answers badly", async () => {
    expect(await code(rig({}, 4, () => Promise.reject(new Error("x"))).pool.analyze(file(), new AbortController().signal))).toBe("unreadable");
    expect(await code(rig({}, 4, async () => decoded(0)).pool.analyze(file(), new AbortController().signal))).toBe("unreadable");
    expect(await code(rig({ maxTrackSeconds: 10 }, 4, async () => decoded(11)).pool.analyze(file(), new AbortController().signal))).toBe("too_long");
    const a = rig();
    const one = code(a.pool.analyze(file(), new AbortController().signal));
    await tick();
    a.workers[0]?.reply({ ok: false });
    expect(await one).toBe("failed");
    const b = rig();
    const two = code(b.pool.analyze(file(), new AbortController().signal));
    await tick();
    b.workers[0]?.onerror?.({});
    expect(await two).toBe("failed");
  });

  it("gives up after the time limit, stops the worker, and frees the lane", async () => {
    const { pool, workers, timers } = rig({ parallelJobs: 1, jobTimeoutSeconds: 7 }, 1);
    const slow = code(pool.analyze(file(), new AbortController().signal));
    const next = pool.analyze(file(), new AbortController().signal);
    await tick();
    expect(timers[0]?.ms).toBe(7000);
    timers[0]?.run();
    expect(await slow).toBe("timeout");
    expect(workers[0]?.terminated).toBe(true);
    await tick();
    expect(workers).toHaveLength(2);
    workers[1]?.reply({ ok: true, analysis: ANALYSIS });
    await next;
  });

  it("cancels a running job and a waiting job, stops the worker, and ignores a late answer", async () => {
    const { pool, workers } = rig({ parallelJobs: 1 }, 1);
    const first = new AbortController();
    const second = new AbortController();
    const running = code(pool.analyze(file(), first.signal));
    const waiting = code(pool.analyze(file(), second.signal));
    await tick();
    second.abort();
    expect(await waiting).toBe("cancelled");
    first.abort();
    expect(await running).toBe("cancelled");
    expect(workers[0]?.terminated).toBe(true);
    workers[0]?.reply({ ok: true, analysis: ANALYSIS });
    expect(workers).toHaveLength(1);
    expect(await code(pool.analyze(file(), first.signal))).toBe("cancelled");
  });

  it("cancels a job that is still decoding", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    const { pool, workers } = rig({}, 4, async () => {
      await gate;
      return decoded();
    });
    const c = new AbortController();
    const job = code(pool.analyze(file(), c.signal));
    await tick();
    c.abort();
    expect(await job).toBe("cancelled");
    release();
    await tick();
    expect(workers).toHaveLength(0);
  });

  it("keeps a cancelled decode's lane until the browser has finished it", async () => {
    const releases: (() => void)[] = [];
    const { pool, workers } = rig({ parallelJobs: 1 }, 1, () => new Promise((resolve) => releases.push(() => resolve(decoded()))));
    const first = new AbortController();
    const cancelled = code(pool.analyze(file(), first.signal));
    const next = pool.analyze(file(), new AbortController().signal);
    await tick();
    first.abort();
    expect(await cancelled).toBe("cancelled");
    await tick();
    expect(releases).toHaveLength(1);
    releases[0]?.();
    await tick();
    expect(releases).toHaveLength(2);
    releases[1]?.();
    await tick();
    workers[0]?.reply({ ok: true, analysis: ANALYSIS });
    await next;
  });

  it("ends at once on a reply that cannot be read, and never decodes a file whose header says it is too long", async () => {
    const a = rig();
    const garbled = code(a.pool.analyze(file(), new AbortController().signal));
    await tick();
    a.workers[0]?.onmessageerror?.({});
    expect(await garbled).toBe("failed");
    let decodes = 0;
    const b = rig({ maxTrackSeconds: 10 }, 4, async () => {
      decodes += 1;
      return decoded();
    });
    // FLAC STREAMINFO: 1000 samples a second, 11000 samples.
    const flac = new Uint8Array(26);
    flac.set([0x66, 0x4c, 0x61, 0x43]);
    flac.set([0, 0x3e, 0x80, 0, 0, 0, 0x2a, 0xf8], 18);
    expect(await code(b.pool.analyze(new Blob([flac]), new AbortController().signal))).toBe("too_long");
    expect(decodes).toBe(0);
  });

  it("dispose cancels everything and refuses new work", async () => {
    const { pool, workers } = rig({ parallelJobs: 1 }, 1);
    const a = code(pool.analyze(file(), new AbortController().signal));
    const b = code(pool.analyze(file(), new AbortController().signal));
    await tick();
    pool.dispose();
    expect([await a, await b]).toEqual(["cancelled", "cancelled"]);
    expect(workers[0]?.terminated).toBe(true);
    expect(await code(pool.analyze(file(), new AbortController().signal))).toBe("cancelled");
  });
});
