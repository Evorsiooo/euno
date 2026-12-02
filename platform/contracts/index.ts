/**
 * `platform/contracts` public boundary.
 *
 * Application code, modules, and Worker services depend exclusively on these
 * interfaces rather than cloud provider SDKs directly.
 */
export type {
  AuthProvider,
  AuthVerificationResult,
  CrossOriginSsoClaim,
  CrossOriginSsoConfig,
  PasswordHasher,
  SessionCookieConfig,
  SessionPrincipal,
  SignedSessionPayload,
  UserRole,
} from "./auth";
export type {
  Coordinator,
  LeaseAcquireResult,
  LeaseRequest,
  RateLimitRequest,
  RateLimitResult,
} from "./coordinator";
export type {
  Database,
  DatabaseTransaction,
  QueryResult,
  SqlParam,
  SqlStatement,
} from "./database";
export type {
  BotGuard,
  BotGuardVerificationResult,
  CleanupSweepResult,
  ScheduledCleanup,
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
} from "./objectStorage";
export type {
  QuotaAccountant,
  QuotaBudgetCheckRequest,
  QuotaCircuitState,
  QuotaGateDecision,
  QuotaLimits,
  QuotaMetricKey,
  QuotaUsageSnapshot,
} from "./quota";
export type {
  JoinDescriptor,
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
