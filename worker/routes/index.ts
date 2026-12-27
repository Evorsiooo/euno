import type { RegisteredRoute } from "../http/defineRoute";
import { createExternalAuthRoutes, type ExternalAuthRouteServices } from "./externalAuth";
import { createAuditRoutes, type AuditRouteServices } from "./audit";
import { createHistoryRoutes, type HistoryRouteServices } from "./history";
import { createReplayVoiceRoutes, type ReplayVoiceRouteServices } from "./replayVoice";
import { createReplayRoutes, type ReplayRouteServices } from "./replays";
import { createPublicReplayRoutes, type PublicReplayRouteServices } from "./replaysPublic";
import { createConnectionRoutes, type ConnectionRouteServices } from "./connections";
import { createStorageRoutes, type StorageRouteServices } from "./storage";
import { createAccountRoutes, type AccountRouteServices } from "./accounts";
import { createAdminCleanupRoutes, type CleanupRouteServices } from "./cleanup";
import { createUserAdminRoutes } from "./userAdmin";
import { createLibraryRoutes, type LibraryRouteServices } from "./library";
import { createPlaylistRoutes, type PlaylistRouteServices } from "./playlists";
import { createLibraryUploadRoutes, type UploadRouteServices } from "./libraryUpload";
import { createScheduleRoutes, type ScheduleRouteServices } from "./schedule";
import { createTimelineRoute, type TimelineRouteServices } from "./timeline";
import { createSetupRoutes, type SetupRouteServices } from "./setup";
import { createImageRoutes, type ImageRouteServices } from "./images";
import { createNowPlayingRoute, type NowPlayingRouteServices } from "./nowPlaying";
import { createClockRoute } from "./clock";
import { createAdminPingRoute, createHealthRoute } from "./health";
import { createSettingsRoutes, type SettingsRouteServices } from "./settings";
import { createStudioSessionRoutes, type StudioSessionRouteServices } from "./studio";
import { createStudioTrackRoutes } from "./studioTracks";
import { createStudioLeaseRoutes, type StudioLeaseRouteServices } from "./studioLease";
import { createVoiceRoutes, type VoiceRouteServices } from "./voice";
import { createStudioCohostRoutes, type StudioCohostRouteServices } from "./studioCohosts";
import { createInstallRoutes, type InstallRouteServices } from "./install";
import { createUpdatesRoutes, type UpdatesRouteServices } from "./updates";
import { createAdminUsageRoutes, type UsageRouteServices } from "./usage";
import { createTrashRoutes, type TrashRouteServices } from "./trash";
import { createBackupRoutes, type BackupRouteServices } from "./backups";

export type { FinishItem, FinishResult, StartFile, StartResult, UploadRouteServices, UploadRuntime } from "./libraryUpload";
export type { ScheduleRouteServices, ScheduleRuntime } from "./schedule";
export type { ImageRouteServices, ImageRuntime } from "./images";
export type { AutoDjRuntime, TimelineRouteServices } from "./timeline";
export type { LibraryRouteServices, LibraryRuntime } from "./library";
export type { PlaylistRouteServices, PlaylistRuntime } from "./playlists";
export type { AuditRouteServices, AuditRuntime } from "./audit";
export type { HistoryRouteServices, HistoryRuntime } from "./history";
export type { ConnectionRouteServices, ConnectionsRuntime } from "./connections";
export type { TrashRouteServices, TrashRuntime } from "./trash";
export type { BackupRouteServices, BackupRuntime } from "./backups";
export type { StorageRouteServices, StorageAdminRuntime } from "./storage";
export type { AccountRouteServices, AccountRuntime } from "./accounts";
export type { ExternalAuthRouteServices, ExternalAuthRuntime } from "./externalAuth";
export type { CleanupAdminServices, CleanupRouteServices } from "./cleanup";
export type { SettingsRouteServices, SettingsRuntime } from "./settings";
export type { StudioLeaseRouteServices } from "./studioLease";
export type { StudioSessionRouteServices, StudioSessions } from "./studio";
export type { VoiceRouteServices } from "./voice";
export type { NowPlayingRouteServices, NowPlayingRuntime } from "./nowPlaying";
export type { InstallRouteServices, InstallRuntime } from "./install";
export type { UpdatesAnswer, UpdatesRouteServices, UpdatesRuntime } from "./updates";
export type { UsageAdminServices, UsagePlan, UsageRouteServices } from "./usage";

/**
 * Optional service resolvers injected by the host entry (`hosts/<host>/`)
 * so route definitions stay decoupled from cloud vendor adapters.
 */
export interface WorkerRouteServices<TBindings>
  extends StudioLeaseRouteServices<TBindings>,
    UsageRouteServices<TBindings>,
    CleanupRouteServices<TBindings>,
    SettingsRouteServices<TBindings>,
    AccountRouteServices<TBindings>,
    ExternalAuthRouteServices<TBindings>,
    StudioCohostRouteServices<TBindings>,
    AuditRouteServices<TBindings>,
    HistoryRouteServices<TBindings>,
    ReplayRouteServices<TBindings>,
    PublicReplayRouteServices<TBindings>,
    ReplayVoiceRouteServices<TBindings>,
    StorageRouteServices<TBindings>,
    ConnectionRouteServices<TBindings>,
    LibraryRouteServices<TBindings>,
    TrashRouteServices<TBindings>,
    BackupRouteServices<TBindings>,
    PlaylistRouteServices<TBindings>,
    UploadRouteServices<TBindings>,
    ScheduleRouteServices<TBindings>,
    ImageRouteServices<TBindings>,
    TimelineRouteServices<TBindings>,
    VoiceRouteServices<TBindings>,
    NowPlayingRouteServices<TBindings>,
    StudioSessionRouteServices<TBindings>,
    SetupRouteServices<TBindings>,
    InstallRouteServices<TBindings>,
    UpdatesRouteServices<TBindings> {}

/** Builds the complete ordered list of typed Worker API routes. */
export function createApiRoutes<TBindings>(
  services?: WorkerRouteServices<TBindings>,
): readonly RegisteredRoute<TBindings>[] {
  return [
    createHealthRoute<TBindings>(services),
    createClockRoute<TBindings>(),
    createAdminPingRoute<TBindings>(),
    ...createAdminUsageRoutes<TBindings>(services),
    ...createAdminCleanupRoutes<TBindings>(services),
    ...createSettingsRoutes<TBindings>(services),
    ...createStudioLeaseRoutes<TBindings>(services),
    ...createAccountRoutes<TBindings>(services),
    ...createExternalAuthRoutes<TBindings>(services),
    ...createUserAdminRoutes<TBindings>(services),
    ...createAuditRoutes<TBindings>(services),
    ...createHistoryRoutes<TBindings>(services),
    ...createReplayRoutes<TBindings>(services),
    ...createPublicReplayRoutes<TBindings>(services),
    ...createReplayVoiceRoutes<TBindings>(services),
    ...createStorageRoutes<TBindings>(services),
    ...createConnectionRoutes<TBindings>(services),
    ...createSetupRoutes<TBindings>(services),
    ...createTrashRoutes<TBindings>(services),
    ...createBackupRoutes<TBindings>(services),
    ...createLibraryRoutes<TBindings>(services),
    ...createPlaylistRoutes<TBindings>(services),
    ...createLibraryUploadRoutes<TBindings>(services),
    ...createScheduleRoutes<TBindings>(services),
    ...createImageRoutes<TBindings>(services),
    ...createVoiceRoutes<TBindings>(services),
    ...createStudioCohostRoutes<TBindings>(services),
    createNowPlayingRoute<TBindings>(services),
    ...createStudioSessionRoutes<TBindings>(services),
    ...createStudioTrackRoutes<TBindings>(services),
    createTimelineRoute<TBindings>(services),
    ...createUpdatesRoutes<TBindings>(services),
    ...createInstallRoutes<TBindings>(services),
  ];
}
