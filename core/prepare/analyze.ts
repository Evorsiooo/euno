/** One call that runs every `Prepare` analysis on decoded audio (runs inside a Web Worker in the app). */
import { findCuePoints } from "./cuePoints";
import { measureIntegratedLufs, measureTruePeakDb } from "./loudnessMeter";
import { estimateTempo } from "./tempoEstimate";
import { estimateKey } from "./keyEstimate";
import { estimateEnergy } from "./energy";
import { DEFAULT_PREPARE_ANALYSIS_OPTIONS, type DecodedPcm, type PrepareAnalysis, type PrepareAnalysisOptions } from "./options";

export function analyzeTrack(pcm: DecodedPcm, options: PrepareAnalysisOptions = DEFAULT_PREPARE_ANALYSIS_OPTIONS): PrepareAnalysis {
  const length = pcm.channels[0]?.length ?? 0;
  const tempo = estimateTempo(pcm, {
    minBpm: options.minBpm,
    maxBpm: options.maxBpm,
    analysisSeconds: options.tempoAnalysisSeconds,
    minConfidence: options.minTempoConfidence,
    minContrast: options.minBeatContrast,
  });
  const integratedLufs = measureIntegratedLufs(pcm.channels, pcm.sampleRate);
  return {
    durationMs: Math.round((length / pcm.sampleRate) * 1000),
    bpm: tempo.bpm,
    bpmConfidence: tempo.confidence,
    beatOffsetMs: tempo.beatOffsetMs,
    energy: estimateEnergy(pcm, integratedLufs),
    camelotKey: estimateKey(pcm, { analysisSeconds: options.tempoAnalysisSeconds, minCorrelation: options.minKeyCorrelation }),
    integratedLufs,
    truePeakDb: measureTruePeakDb(pcm.channels),
    cues: findCuePoints(pcm, { silenceDb: options.silenceDb, fullLevelWithinDb: options.fullLevelWithinDb, smoothingMs: options.cueSmoothingMs }),
  };
}
