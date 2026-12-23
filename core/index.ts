/**
 * `core/` public boundary.
 *
 * Guarantees: zero UI framework coupling, zero DOM globals, zero cloud vendor
 * SDK imports, and zero optional module imports.
 */
export {
  clampInteger,
  computeClockSnapshot,
  computeProgressPermille,
  computeRemainingMs,
  DEFAULT_SERVER_CLOCK_MAX_RTT_MS,
  selectBestClockSnapshot,
  toSafeIntegerMs,
  toServerTimeUtcMs,
  type ClockPingSample,
  type ClockSyncSnapshot,
} from "./clock/serverClock";
export {
  AudioOutputClockAnchor,
  contextTimeSecToMs,
  DEFAULT_MAX_HISTORY,
  DEFAULT_MAX_RTT_MS,
  DEFAULT_STALE_AFTER_MS,
  ServerClockTracker,
  type AudioOutputAnchorInput,
  type OutputClockSlipCheck,
  type ServerClockTrackerConfig,
} from "./clock/outputClock";
export {
  mediaMs,
  monoMs,
  utcMs,
  type ClockAnchor,
  type MediaMs,
  type MonoMs,
  type UtcMs,
} from "./clock/time";
export {
  type AudioState,
  type BrowserEngineProfile,
  type ClockResyncReason,
  type DeckErrorCode,
  type DeckId,
  type DeckSlot,
  type DeckState,
  type FailureCode,
  type PlaybackCommand,
  type PlaybackEvent,
  type PlaybackIntent,
  type PlaybackSource,
  type PlaybackState,
  type PlaybackStatus,
  type PlaybackTransition,
  type PositionObservation,
  type ScheduledTimelineItem,
  type TimelineItem,
  type TimelineRefreshReason,
  type Transport,
} from "./playback/types";
export { parseScheduledTimeline, type TempoLimits } from "./playback/timeline";
export { isTempoActive, mediaAdvanceMs, rateAt, tempoEndMs, wallClockForMediaMs, type TempoShape } from "./playback/tempo";
export {
  DEFAULT_PLAYBACK_CONFIG,
  resolvePlaybackConfig,
  type PlaybackMachineConfig,
  type ResolvedPlaybackConfig,
} from "./playback/config";
export { createPlaybackState, reducePlayback, type InitialPlaybackStateOptions } from "./playback/machine";
export { computeReconnectDelayMs } from "./playback/recovery";
export { derivePlaybackStatus } from "./playback/status";
export {
  DEFAULT_DRIFT_SERVO_CONFIG,
  evaluatePlaybackDrift,
  type DeferSeekReason,
  type DriftCorrection,
  type DriftEvaluationInput,
  type DriftServoConfig,
} from "./playback/driftServo";
export {
  createAfkGuardState,
  createTabOwnershipState,
  DEFAULT_TAB_HANDOFF_FADE_MS,
  mayPlay,
  reduceAfkGuard,
  reduceTabOwnership,
  TabOwnershipDriver,
  type AfkGuardConfig,
  type AfkGuardEffect,
  type AfkGuardEvent,
  type AfkGuardState,
  type AfkGuardTransition,
  type AfkListenerIntent,
  type ChannelLike,
  type LockManagerLike,
  type TabChannelMessage,
  type TabOwnershipCommand,
  type TabOwnershipConfig,
  type TabOwnershipDriverOptions,
  type TabOwnershipEvent,
  type TabOwnershipState,
  type TabOwnershipTransition,
  type TabRole,
} from "./playback/sessionGuards";
export {
  computeLoudnessAdjustment,
  computeLoudnessGainLinear,
  DEFAULT_MAX_BOOST_DB,
  DEFAULT_MAX_CUT_DB,
  DEFAULT_MAX_TRUE_PEAK_DB,
  DEFAULT_TARGET_LUFS,
  gainDbToLinear,
  lufsToGainDb,
  type LoudnessAdjustmentResult,
  type LoudnessGainOptions,
  type LoudnessLimits,
} from "./automix/loudness";
export { DEFAULT_TRACK_SELECTION_TUNING, type TrackSelectionTuning } from "./automix/trackSelectorHelpers";
export {
  BaseTrackSelector,
  type PlayHistoryEntry,
  type PlaylistRule,
  type RotationMode,
  type SeparationRelaxationLevel,
  type SeparationRules,
  type TrackCandidate,
  type TrackSelectionContext,
  type SequentialCursor,
  type TrackSelectionResult,
  type TrackSelector,
} from "./automix/trackSelector";
export {
  advanceTimeline,
  EMPTY_AUTO_DJ_STATE,
  onAirItem,
  upcomingItems,
  type AdvanceInput,
  type AutoDjItem,
  type AutoDjMix,
  type AutoDjState,
  type AutoDjTrack,
  type PlaylistMemory,
} from "./automix/advance";
export { changeableItems, editTimeline, playableItems, type EditInput, type QueueEdit } from "./automix/edit";
export { arePlayHoursValid, playsAt, type PlayHours, type PlayWindow } from "./automix/playHours";
export {
  computeVirtualOnAirCursor,
  DEFAULT_CROSSFADE_MS,
  MINIMAL_TIER_MAX_CROSSFADE_MS,
  planAutomixTransition,
  resolveTransitionExecution,
  type AutomixCurve,
  type AutomixTransitionPlan,
  type PlanAutomixTransitionInput,
  type PreparedTrackCueMeta,
  type TransitionExecutionInput,
  type VirtualOnAirCursor,
  type VirtualScheduleItem,
} from "./automix/transitionPlanner";
export { DEFAULT_TEMPO_RETURN_MS, MAX_BEATMATCH_TEMPO_RATIO, MIN_BEATMATCH_TEMPO_RATIO, type TempoRatioLimits } from "./automix/tempoRatio";
export {
  createTierLadderState,
  DEFAULT_TIER_LADDER_CONFIG,
  DEVICE_TIER_ORDER,
  evaluateDeviceTierStep,
  getTierCapabilities,
  type DeviceHealthSample,
  type DeviceTier,
  type DeviceTierLadderState,
  type TierCapabilities,
  type TierCrossfadeMode,
  type TierLadderConfig,
  type TierManualOverride,
} from "./tiering/deviceTierLadder";
export {
  DEFAULT_STUDIO_LOG_MAX_ENTRIES,
  DEFAULT_STUDIO_MAX_APPLY_AHEAD_MS,
  STUDIO_MAX_ID_LENGTH,
  STUDIO_MAX_TEXT_LENGTH,
  parseStudioCommand,
  STUDIO_PROTOCOL_VERSION,
  type AppendStudioCommandError,
  type AppendStudioCommandResult,
  type AutodjDuckCommand,
  type AutodjQueueCommand,
  type AutodjSkipCommand,
  type AutodjMoveCommand,
  type AutodjRemoveCommand, type AutodjPauseCommand, type AutodjResumeCommand,
  type BroadcastEndCommand,
  type BroadcastStartCommand,
  type CrossfaderSetCommand,
  type DeckCueCommand,
  type DeckEqCommand,
  type DeckGainCommand,
  type DeckLoadCommand,
  type DeckPauseCommand,
  type DeckPflCommand,
  type DeckPlayCommand,
  type DeckSeekCommand,
  type MicMuteCommand,
  type ParseStudioCommandResult,
  type ReplayMarkerCommand,
  type SoundboardTriggerCommand,
  type StudioBroadcastMode,
  type StudioCommand,
  type StudioCommandEnvelope,
  type StudioCommandLogState,
  type StudioCommandType,
  type StudioCrossfadeCurve,
  type StudioDeckId,
  type StudioParseLimits,
} from "./studio/protocol";
export { appendStudioCommand, createStudioCommandLog, syncStudioLog, type StudioSyncResult } from "./studio/commandLog";
export {
  applyStudioCommand,
  createStudioSnapshot,
  studioCommandEffectiveAtUtcMs,
  studioDeckPositionAt,
  type StudioDeckSnapshot,
  type StudioSnapshot,
} from "./studio/snapshot";
export {
  computeCrossfaderGains,
  computePflRouting,
  computeThreeBandEqGains,
  computeVoiceLevellerParams,
  createTalkDetectorState,
  DEFAULT_EQ_MAX_DB,
  DEFAULT_EQ_MIN_DB,
  DEFAULT_TALK_DETECTOR_CONFIG,
  evaluateTalkDetector,
  type CrossfaderGains,
  type PflRoutingState,
  type TalkDetectorConfig,
  type TalkDetectorPhase,
  type TalkDetectorState,
  type ThreeBandEqGains,
  type VoiceLevellerConfig,
  type VoiceLevellerParams,
} from "./studio/mixerGraph";

export { DEFAULT_VOICE_LEVELLER_SHAPE } from "./studio/talkDetector";

export {
  DEFAULT_LISTENER_VOICE_HEARTBEAT_MS,
  DEFAULT_LISTENER_VOICE_RETRY_JITTER, DEFAULT_LISTENER_VOICE_SWITCH_FADE_MS,
  LISTENER_VOICE_BOUNDS,
  DEFAULT_LISTENER_VOICE_RECHECK_MS,
  DEFAULT_LISTENER_VOICE_RENEW_BEFORE_MS,
  DEFAULT_LISTENER_VOICE_RETRY_BASE_MS,
  DEFAULT_LISTENER_VOICE_RETRY_MAX_MS,
  DEFAULT_CLIENT_REQUEST_TIMEOUT_SECONDS,
  DEFAULT_STATION_NAME,
  DEFAULT_STATION_TAGLINE,
  DEFAULT_STATION_TIME_ZONE,
} from "./station/defaults";

export {
  ACCENT_FILL_LIGHTNESS,
  ACCENT_LABEL,
  MIN_ACCENT_LABEL_CONTRAST,
  accentLabelContrast,
  contrastRatio,
  oklchToLinearRgb,
  type LinearRgb,
} from "./color/oklch";
export {
  DEFAULT_ACCENT_CHROMA,
  DEFAULT_ACCENT_HUE,
  DEFAULT_HOME_BLOCKS,
  DEFAULT_THEME_CHOICE,
  HOME_BLOCK_IDS,
  MAX_ACCENT_CHROMA,
  MAX_HOME_LINKS,
  MAX_LINK_LABEL,
  MAX_LINK_URL,
  THEME_CHOICES,
  type HomeBlockId,
  type HomeBlockSetting,
  type HomeLink,
  type ThemeChoice,
} from "./station/home";
export {
  AUDIO_CONTENT_TYPES,
  AUDIO_HEAD_BYTES,
  SHA256_HEX,
  audioKindOf,
  isConvertibleAudio,
  audioKindOfContentType,
  audioObjectKey,
  hashOfAudioKey,
  type AudioKind,
} from "./library/audio";
export { baseName, isPlaylistFileName, matchEntries, parsePlaylistFile, playlistNameOf } from "./library/playlistFile";
export type { AddedFile, ImportMatch, ParsedPlaylist, PlaylistEntry } from "./library/playlistFile";
export {
  analyzeTrack,
  DEFAULT_PREPARE_ANALYSIS_OPTIONS,
  estimateTempo,
  findCuePoints,
  measureIntegratedLufs,
  measureTruePeakDb,
  type DecodedPcm,
  type PrepareAnalysis,
  type PrepareAnalysisOptions,
  type PreparedCues,
} from "./prepare";
export * from "./schedule";
export { IMAGE_CONTENT_TYPES, IMAGE_HEAD_BYTES, hashOfImageKey, imageKindOf, imageKindOfContentType, imageObjectKey, STATION_LOGO_OWNER, type ImageKind } from "./library/image";
