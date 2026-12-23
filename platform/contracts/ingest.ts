/** Adding tracks (ADR 0002): what `start` and `finish` take and answer, for the upload screen and the upload service. */

export interface StartFile {
  readonly hash: string;
  readonly bytes: number;
  readonly kind: "mp3" | "m4a";
}

export type StartResult =
  /** Already stored. `trackId` is a track that uses that audio, when there is one. */
  | { readonly hash: string; readonly status: "exists"; readonly trackId?: string }
  | {
      readonly hash: string;
      readonly status: "upload";
      readonly uploadId: string;
      readonly uploadUrl: string;
      readonly contentType: string;
      readonly expiresAtUtcMs: number;
    }
  | {
      readonly hash: string;
      readonly status: "refused";
      readonly reason: "too_big" | "storage_full" | "busy" | "invalid" | "duplicate" | "unavailable";
    };

export interface FinishItem {
  readonly uploadId: string;
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  readonly durationMs: number;
  readonly bpm: number | null;
  readonly energy: number | null;
  readonly camelotKey: string | null;
  readonly beatOffsetMs: number | null;
  readonly integratedLufs: number | null;
  readonly cues: {
    readonly startMs: number | null;
    readonly introMs: number | null;
    readonly outroMs: number | null;
    readonly endMs: number | null;
  };
  readonly isJingle: boolean;
  readonly allowLoopMix: boolean;
}

export type FinishResult =
  | {
      readonly uploadId: string;
      readonly status: "added";
      readonly trackId: string;
    }
  | {
      readonly uploadId: string;
      readonly status: "failed";
      readonly reason: "not_found" | "invalid" | "missing" | "size" | "format" | "retry";
    };
