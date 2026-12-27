/**
 * `platform/contracts` public boundary.
 *
 * Application code, modules, and Worker services depend exclusively on these
 * interfaces rather than cloud provider SDKs directly.
 */
export { sanitizeObjectKey } from "./objectKey";
export { normalizeUsername } from "./auth";
export type { AuditAction, AuditActorKind, AuditEntry, AuditLog, AuditQuery, NewAuditEntry } from "./audit";
export type { PlayedTrack, PlayHistoryQuery, PlayHistoryStore } from "./history";
export type { NowPlayingMode, NowPlayingSnapshot, NowPlayingStore, NowPlayingTrack } from "./nowPlaying";
export { tagKey, foldText, searchText } from "./library";
export { PLAYLIST_MODES, isPlaylistMode, modeHasInterval } from "./playlists";
export type { Playlist, PlaylistDraft, PlaylistMode, PlaylistStore, PlaylistTrack } from "./playlists";
export type { KnownObject, LibraryStore, NewStoredObject, NewTrack, PendingUpload, UploadStore, Track, TrackCues, TrackEdit, TrackQuery } from "./library";
export type { OldTrash, Purged, TrashStore, TrashedTrack, UnusedObject } from "./trash";
export type { BackupBucket, BackupPreset, BackupStorageRecord, BackupSummary } from "./backup";
export type {
  AccountOperations,
  IssueResetCodeResult,
  RedeemResetCodeResult,
  ChangePasswordResult,
  CreateUserResult,
  UserChangeResult,
  UserListPage,
  UserListQuery,
  AccountRules,
  SetupResult,
  SignInResult,
  AuthProvider,
  ExternalIdentity,
  ExternalSignInProvider,
  AuthVerificationResult,
  ChannelScope,
  ChannelScopeWire,
  CrossOriginSsoClaim,
  CrossOriginSsoConfig,
  NewUser,
  PasswordHasher,
  ResetCodeStore,
  Permission,
  SessionCookieConfig,
  SessionPrincipal,
  SignedSessionPayload,
  UserRecord,
  UserRole,
  UserStore,
} from "./auth";
export {
  channelScopeToWire,
  hasPermission,
  isUserRole,
  makePrincipal,
  parseChannelScope,
  permissionsForRole,
  scopeCoversChannel,
} from "./permissions";
export type {
  Coordinator,
  LeaseState,
  LeaseAcquireResult,
  LeaseRequest,
  RateLimitRequest,
  RateLimitResult,
} from "./coordinator";
export { DatabaseBatchLimitError } from "./database";
export { CLEANUP_SETTING_BOUNDS, DEFAULT_USAGE_SETTINGS, SAFE_DATABASE_BATCH_SIZE, USAGE_SETTING_BOUNDS } from "./bounds";
export type {
  Database,
  QueryResult,
  SqlParam,
  SqlStatement,
} from "./database";
export type {
  BotGuard,
  BotGuardVerificationResult,
} from "./guards";
export type {
  ByteRange,
  ObjectStorage,
  PresignedPutRequest,
  PresignedPutResult,
  StorageProviderKind,
  StorageTargetConfig,
  StorageTargetId,
  StoredObjectHead,
  ObjectBackend,
} from "./objectStorage";
export type { AddedStorageTarget, StorageTargetChange, StorageTargetStore } from "./storageTargets";
export type {
  UsageCheckRequest,
  UsageDecision,
  UsageEvaluator,
  UsageIncrement,
  UsageKey,
  UsageLimit,
  UsageOverview,
  UsageOverviewRow,
  UsageReading,
  UsageRecorder,
  UsageSettings,
  PlanRecord,
  PlanRecords,
  UsageSettingsChange,
  UsageSettingsStore,
  UsageSource,
  UsageState,
  UsageStore,
  UsageWindow,
} from "./usage";
export type {
  JoinDescriptor,
  RoomMember,
  JoinRequest,
  OpenRoomRequest,
  ParticipantRole,
  VoiceBudgetState,
  VoiceBudgetView,
  VoiceCapabilities,
  VoiceFailureKind,
  VoiceProviderId,
  VoiceTransport,
  VoiceUsageEvent,
  VoiceUsageMetric,
  VoiceUsageSink,
} from "./voiceTransport";
export type { ScheduleSnapshot, ScheduleStore, StoredShow } from "./schedule";
export type { AutoDjCursor, AutoDjPlaylist, AutoDjStore, AutoDjTrackRow } from "./autoDj";
export type { ImageStore, PictureObject, PictureOwnerKind } from "./images";
export type { ReleaseFeed, ReleaseInfo } from "./releaseFeed";
export type { PlanFeed } from "./planFeed";
export { SourceHostError } from "./sourceHost";
export type { SourceChange, SourceCheck, SourceCommit, SourceFile, SourceHost, SourceTreeEntry } from "./sourceHost";
export type { NewReplay, Replay, ReplayDeskEvent, ReplayEdit, ReplayTrack, ReplayVoiceFile } from "./replays";
export { sha256Hex } from "./sha256";
export * from "./ingest";
