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
  SessionPrincipal,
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
  ParticipantRole,
  ParticipantToken,
  ParticipantTokenRequest,
  VoiceRoomConfig,
  VoiceTransport,
} from "./voiceTransport";
