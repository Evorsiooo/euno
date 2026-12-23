/**
 * Tuning for the track analysis done by `Prepare` (ADR 0001 decision "heavy analysis runs at ingest", ADR 0002
 * decision 2). The values here are only seed defaults for the admin `prepare` settings group; every number is
 * UNVALIDATED (starting guesses, not measured on a real library).
 */
export interface PrepareAnalysisOptions {
  /** Quietest level (dBFS, 50 ms windows) that still counts as sound when finding where a track starts and ends. */
  readonly silenceDb: number;
  /** How far below the track's usual loud level (dB) a part may be and still count as "full level" for the intro and outro marks. */
  readonly fullLevelWithinDb: number;
  /** Length of the smoothing window used for the intro and outro marks (ms). */
  readonly cueSmoothingMs: number;
  /** Slowest and fastest tempo (BPM) that may be reported. Other results are doubled or halved into this range. */
  readonly minBpm: number;
  readonly maxBpm: number;
  /** Seconds taken from the middle of the track for tempo analysis (the whole track when shorter). */
  readonly tempoAnalysisSeconds: number;
  /** Lowest confidence (0 to 1) at which a tempo is reported; below it the tempo is null. */
  readonly minTempoConfidence: number;
  /** How much the level must move (compared with its average) before any tempo is reported; steady tones and plain noise stay below it. */
  readonly minBeatContrast: number;
  /** How well (0 to 1) a track's notes must fit a key before a key is reported. */
  readonly minKeyCorrelation: number;
}

export const DEFAULT_PREPARE_ANALYSIS_OPTIONS: PrepareAnalysisOptions = {
  silenceDb: -50,
  fullLevelWithinDb: 6,
  cueSmoothingMs: 1_000,
  minBpm: 70,
  maxBpm: 180,
  tempoAnalysisSeconds: 90,
  minTempoConfidence: 0.15,
  minBeatContrast: 0.1,
  minKeyCorrelation: 0.6,
};

/** Decoded audio as the analysis sees it: one `Float32Array` per channel, all the same length. */
export interface DecodedPcm {
  readonly sampleRate: number;
  readonly channels: readonly Float32Array[];
}

/** Where playback starts, the intro ends, the outro starts and the track ends, in whole ms. Same meaning as `TrackCues` in the Library. */
export interface PreparedCues {
  readonly startMs: number | null;
  readonly introMs: number | null;
  readonly outroMs: number | null;
  readonly endMs: number | null;
}

export interface PrepareAnalysis {
  readonly durationMs: number;
  /** Null when no steady beat was found (or the track is a jingle-length clip). */
  readonly bpm: number | null;
  /** 0 to 1; how sure the tempo is. 0 when there is no tempo. */
  readonly bpmConfidence: number;
  /** A beat's place, in ms from the start (ADR 0001, decision 9); null without a tempo. */
  readonly beatOffsetMs: number | null;
  /** 0 to 1; null for silence. */
  readonly energy: number | null;
  /** Camelot code such as "8A"; null when no key fits well. */
  readonly camelotKey: string | null;
  /** EBU R128 integrated loudness (gated); null for silence or audio shorter than 400 ms. */
  readonly integratedLufs: number | null;
  /** Highest true peak in dBTP (4x oversampled); null for digital silence. */
  readonly truePeakDb: number | null;
  readonly cues: PreparedCues;
}
