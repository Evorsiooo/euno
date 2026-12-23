import { DEFAULT_PREPARE_ANALYSIS_OPTIONS as D } from "../../core";
import { defineGroup, int, num } from "./fields";

/**
 * Prepare (ADR 0002 decision 2): how the admin's browser analyses a track before upload. Read by the Add tracks screen. Admin-only:
 * the numbers change the admin's own browser work, nothing a listener sees. Seeds for the analysis come from `core/prepare`; every
 * value is UNVALIDATED (starting guesses, not measured on a real library).
 */
export const PREPARE_GROUP = defineGroup(
  "prepare",
  "admin",
  {
    /** Tracks analysed at the same time. The browser also caps this at the number of processor cores it reports. */
    parallelJobs: int(2, 1, 8),
    /** Longest one track may take to analyse before it is given up (seconds). */
    jobTimeoutSeconds: int(120, 5, 3_600),
    /** Longest track that is analysed (seconds). Decoded audio is large (5 minutes of stereo at 44.1 kHz is about 106 MB, and the file is decoded before its length is known), so the top is 1 hour. */
    maxTrackSeconds: int(900, 10, 3_600),
    /** Sample rate the audio is decoded at for analysis. Fixed, so results do not depend on the file. */
    decodeSampleRate: int(44_100, 8_000, 96_000),
    /** Bit rate of the m4a made from a WAV, FLAC, Ogg or WebM file. */
    convertBitrateKbps: int(192, 96, 320),
    silenceDb: num(D.silenceDb, -120, 0),
    fullLevelWithinDb: num(D.fullLevelWithinDb, 0, 40),
    cueSmoothingMs: int(D.cueSmoothingMs, 50, 10_000),
    minBpm: num(D.minBpm, 20, 400),
    maxBpm: num(D.maxBpm, 20, 400),
    tempoAnalysisSeconds: int(D.tempoAnalysisSeconds, 10, 600),
    minTempoConfidence: num(D.minTempoConfidence, 0, 1),
    minBeatContrast: num(D.minBeatContrast, 0, 5),
    minKeyCorrelation: num(D.minKeyCorrelation, 0, 1),
  },
  (v) => v.minBpm <= v.maxBpm,
);
