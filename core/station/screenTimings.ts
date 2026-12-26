/**
 * How often the browser's screens look, redraw, wait and retry. Each is an admin setting (the `screenTiming` group);
 * these are the seed values and safety bounds, shared so the server and the browser start from one place. All UNVALIDATED.
 */
export const SCREEN_TIMINGS = {
  /** The DJ desk reads where its decks are. */
  deskLookMs: { seed: 200, min: 50, max: 2_000 },
  /** The longest track the desk reads in full to draw its waveform; 0 switches waveforms off. */
  deskWaveformMaxMs: { seed: 1_200_000, min: 0, max: 7_200_000 },
  /** The longest the desk waits for a track it reads to draw its waveform. */
  deskWaveformReadMs: { seed: 60_000, min: 5_000, max: 600_000 },
  /** A listener's player moves its decks to follow the desk. */
  deskFollowLookMs: { seed: 200, min: 50, max: 2_000 },
  /** A replay moves on: next file, position shown. */
  replayLookMs: { seed: 250, min: 50, max: 2_000 },
  /** A replay checks for speech to lower the music. */
  replayListenMs: { seed: 50, min: 20, max: 1_000 },
  /** A listener's player checks for speech to lower the music. */
  duckLookMs: { seed: 50, min: 20, max: 1_000 },
  /** The step of a fade between two voice connections. */
  crossfadeStepMs: { seed: 50, min: 10, max: 500 },
  /** The Studio checks the air for silence. */
  deadAirLookMs: { seed: 250, min: 50, max: 2_000 },
  /** The redraw of a level meter for someone who asked for less movement. */
  stillMeterMs: { seed: 1_000, min: 250, max: 10_000 },
  /** The redraw of the Audio check meter. */
  audioCheckDrawMs: { seed: 100, min: 30, max: 2_000 },
  /** The Live page reads the microphone's state. */
  livePageLookMs: { seed: 500, min: 100, max: 5_000 },
  /** The step of the fade when playback moves to another tab. */
  tabFadeStepMs: { seed: 30, min: 10, max: 500 },
  /** How long the player watches frame rate to judge the device. */
  healthFrameWindowMs: { seed: 500, min: 100, max: 5_000 },
  /** The pause after typing before a search is sent. */
  searchPauseMs: { seed: 250, min: 0, max: 3_000 },
  /** A schedule screen moves its "On now" mark. */
  onNowTickMs: { seed: 30_000, min: 1_000, max: 600_000 },
  /** The wait before asking again about the next show when nothing better is known. */
  showCheckFallbackMs: { seed: 30_000, min: 5_000, max: 600_000 },
  /** The host looks for co-hosts while the room is quiet, in seconds. Every look counts as a request. */
  cohostLookSeconds: { seed: 15, min: 3, max: 300 },
  /** The first wait before a voice recording piece is sent again; later waits are longer. */
  recordRetryMs: { seed: 3_000, min: 500, max: 60_000 },
  /** How many times one voice recording piece, or the question whether to record, is tried. A count, not a time. */
  recordTries: { seed: 4, min: 1, max: 20 },
  /** The longest one recording request may take. */
  recordRequestMs: { seed: 30_000, min: 5_000, max: 300_000 },
  /** How long going live waits for the browser to allow sound. */
  audioResumeWaitMs: { seed: 500, min: 100, max: 10_000 },
  /** How long adding files runs before the time left is shown. */
  uploadEstimateAfterMs: { seed: 10_000, min: 1_000, max: 120_000 },
} as const;

export type ScreenTimingKey = keyof typeof SCREEN_TIMINGS;
export type ScreenTimings = Readonly<Record<ScreenTimingKey, number>>;

export const SCREEN_TIMING_SEEDS = Object.fromEntries(
  Object.entries(SCREEN_TIMINGS).map(([key, value]) => [key, value.seed]),
) as ScreenTimings;
