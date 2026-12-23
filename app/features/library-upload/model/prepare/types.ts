import type { PrepareAnalysis, PrepareAnalysisOptions } from "../../../../../core";

/** The admin `prepare` settings (platform/settings/prepareGroup.ts), as the pool needs them. */
export interface PrepareSettings extends PrepareAnalysisOptions {
  readonly parallelJobs: number;
  readonly jobTimeoutSeconds: number;
  readonly maxTrackSeconds: number;
  readonly decodeSampleRate: number;
  readonly convertBitrateKbps: number;
}

/** Why a track could not be analysed. Codes only: the screen chooses the words (ADR 0004, decision 6). */
export type PrepareErrorCode = "unreadable" | "unsupported" | "too_long" | "timeout" | "cancelled" | "failed";

export class PrepareError extends Error {
  constructor(readonly code: PrepareErrorCode) {
    super(code);
    this.name = "PrepareError";
  }
}

/** What the main thread sends the worker: the decoded channels (transferred, not copied) and the analysis numbers. */
export interface WorkerRequest {
  readonly sampleRate: number;
  readonly channels: readonly Float32Array[];
  readonly options: PrepareAnalysisOptions;
}

export type WorkerReply = { readonly ok: true; readonly analysis: PrepareAnalysis } | { readonly ok: false };

/** The part of a Worker the pool uses. A fake stands in for it in tests. */
export interface WorkerLike {
  postMessage(message: WorkerRequest, transfer: Transferable[]): void;
  terminate(): void;
  onmessage: ((event: { readonly data: WorkerReply }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  /** A reply that could not be read. */
  onmessageerror: ((event: unknown) => void) | null;
}

/** Turns a file's bytes into decoded channels at `sampleRate`. Rejects when the bytes are not audio the browser can decode. */
export type Decoder = (bytes: ArrayBuffer, sampleRate: number) => Promise<{ readonly sampleRate: number; readonly channels: readonly Float32Array[] }>;

export interface PreparePool {
  /**
   * Analyses one track. Rejects with `PrepareError`. At most `parallelJobs` run at once; the rest wait their turn.
   * `bytes`, when the caller already has the file in memory, are used instead of reading it again. The decoder takes
   * them over: they are empty afterwards.
   */
  analyze(file: Blob, signal: AbortSignal, bytes?: ArrayBuffer): Promise<PrepareAnalysis>;
  /** Stops every running job and drops the waiting ones. */
  dispose(): void;
}
