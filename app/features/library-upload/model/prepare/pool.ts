import { declaredSeconds, type PrepareAnalysis, type PrepareAnalysisOptions } from "../../../../../core";
import { PrepareError, type Decoder, type PreparePool, type PrepareSettings, type WorkerLike, type WorkerReply } from "./types";

interface Job {
  readonly file: Blob;
  /** Already read by the caller; otherwise the job reads the file when its turn comes. */
  readonly bytes: ArrayBuffer | undefined;
  readonly signal: AbortSignal;
  readonly resolve: (analysis: PrepareAnalysis) => void;
  readonly reject: (error: PrepareError) => void;
  /** Removes the listener that drops the job while it waits. Set by `analyze`. */
  forget?: () => void;
}

export interface PoolDeps {
  readonly settings: () => PrepareSettings;
  readonly makeWorker: () => WorkerLike;
  readonly decode: Decoder;
  /** Processor cores the browser reports; the pool never runs more jobs than this. */
  readonly cores: number;
  readonly setTimer?: (run: () => void, ms: number) => unknown;
  readonly clearTimer?: (id: unknown) => void;
}

/**
 * A bounded pool of analysis jobs. Each job decodes its file on the main thread, then hands the channels to a fresh worker. A job
 * ends by an answer, a time limit, a cancel or an error; its worker is always stopped, so a stuck job never holds a lane. The limit
 * on parallel jobs is `min(setting, cores)`, read again for every job so a changed setting applies to the next track.
 */
export function createPreparePool(deps: PoolDeps): PreparePool {
  const waiting: Job[] = [];
  const running = new Set<() => void>();
  const setTimer = deps.setTimer ?? ((run, ms) => setTimeout(run, ms));
  const clearTimer = deps.clearTimer ?? ((id) => clearTimeout(id as ReturnType<typeof setTimeout>));
  let disposed = false;
  // Jobs given up while the browser was still decoding them. A decode cannot be stopped, so each keeps its lane until it
  // ends; otherwise the next one would pile its memory on top.
  let abandoned = 0;

  const limit = (): number => Math.max(1, Math.min(deps.settings().parallelJobs, deps.cores));

  function pump(): void {
    while (!disposed && running.size + abandoned < limit()) {
      const job = waiting.shift();
      if (job === undefined) return;
      void run(job);
    }
  }

  async function run(job: Job): Promise<void> {
    job.forget?.();
    const settings = deps.settings();
    let worker: WorkerLike | null = null;
    let timer: unknown = null;
    let finished = false;
    let decoding = false;
    const stop = (): void => {
      worker?.terminate();
      if (timer !== null) clearTimer(timer);
      running.delete(cancel);
      if (decoding) abandoned += 1;
    };
    const end = (settle: () => void): void => {
      if (finished) return;
      finished = true;
      stop();
      job.signal.removeEventListener("abort", cancel);
      settle();
      pump();
    };
    const fail = (code: PrepareError["code"]): void => end(() => job.reject(new PrepareError(code)));
    function cancel(): void {
      fail("cancelled");
    }
    running.add(cancel);
    job.signal.addEventListener("abort", cancel);
    timer = setTimer(() => fail("timeout"), settings.jobTimeoutSeconds * 1000);
    try {
      const bytes = await bytesOf(job);
      if (finished) return;
      // Where the header says how long it is, an over-long track is never decoded.
      if ((declaredSeconds(new Uint8Array(bytes)) ?? 0) > settings.maxTrackSeconds) return fail("too_long");
      decoding = true;
      const decoded = await deps.decode(bytes, settings.decodeSampleRate).catch(() => null);
      decoding = false;
      if (finished) {
        abandoned -= 1;
        return pump();
      }
      if (decoded === null) return fail("unreadable");
      const seconds = (decoded.channels[0]?.length ?? 0) / decoded.sampleRate;
      if (!(seconds > 0)) return fail("unreadable");
      if (seconds > settings.maxTrackSeconds) return fail("too_long");
      worker = deps.makeWorker();
      worker.onmessage = (event: { readonly data: WorkerReply }) => {
        const reply = event.data;
        if (reply.ok) end(() => job.resolve(reply.analysis));
        else fail("failed");
      };
      worker.onerror = () => fail("failed");
      worker.onmessageerror = () => fail("failed");
      const options = analysisOptionsOf(settings);
      worker.postMessage(
        { sampleRate: decoded.sampleRate, channels: decoded.channels, options },
        decoded.channels.map((channel) => channel.buffer as ArrayBuffer),
      );
    } catch {
      fail("failed");
    }
  }

  return {
    analyze(file, signal, bytes) {
      return new Promise<PrepareAnalysis>((resolve, reject) => {
        if (disposed || signal.aborted) return reject(new PrepareError("cancelled"));
        const job: Job = { file, bytes, signal, resolve, reject };
        waiting.push(job);
        // While the job waits, an abort removes it. Once it starts, `run` takes over the listener and removes it when the job ends.
        const dropWhileWaiting = (): void => {
          const at = waiting.indexOf(job);
          if (at >= 0) {
            waiting.splice(at, 1);
            reject(new PrepareError("cancelled"));
          }
        };
        signal.addEventListener("abort", dropWhileWaiting, { once: true });
        job.forget = () => signal.removeEventListener("abort", dropWhileWaiting);
        pump();
      });
    },
    dispose() {
      disposed = true;
      for (const job of waiting.splice(0)) job.reject(new PrepareError("cancelled"));
      for (const cancel of [...running]) cancel();
    },
  };
}

/** The file as the caller read it, or read now. */
const bytesOf = async (job: Job): Promise<ArrayBuffer> => job.bytes ?? job.file.arrayBuffer();

/** The analysis numbers out of the settings: everything but the pool's own limits. */
function analysisOptionsOf(settings: PrepareSettings): PrepareAnalysisOptions {
  return {
    silenceDb: settings.silenceDb,
    fullLevelWithinDb: settings.fullLevelWithinDb,
    cueSmoothingMs: settings.cueSmoothingMs,
    minBpm: settings.minBpm,
    maxBpm: settings.maxBpm,
    tempoAnalysisSeconds: settings.tempoAnalysisSeconds,
    minTempoConfidence: settings.minTempoConfidence,
    minBeatContrast: settings.minBeatContrast,
    minKeyCorrelation: settings.minKeyCorrelation,
  };
}

/** The pool the app uses: a module worker per job, the browser's decoder, the reported core count. */
export function createBrowserPreparePool(settings: () => PrepareSettings): PreparePool {
  return createPreparePool({
    settings,
    makeWorker: () => new Worker(new URL("./analysis.worker.ts", import.meta.url), { type: "module" }) as unknown as WorkerLike,
    decode: async (bytes, rate) => (await import("./decode")).decodeInBrowser(bytes, rate),
    cores: navigator.hardwareConcurrency || 2,
  });
}
