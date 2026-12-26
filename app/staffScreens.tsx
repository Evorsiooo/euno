// The Studio, upload and Admin screens. Only `App.tsx` loads this file, and only at /admin and /studio.
import { lazy, useEffect, type ComponentType, type ReactNode } from "react";
import { navigate, useSearch } from "./navigation/location";
import { FramePage } from "./shells/frame-page";
import type { Addressed } from "./shared/ui/address";

/** Each screen is its own download, fetched when its page is first opened. */
function later<P extends object>(load: () => Promise<ComponentType<P>>) {
  return lazy(async () => ({ default: await load() }));
}
const AdvancedScreen = later(() => import("./features/advanced-settings/ui/advanced-screen").then((m) => m.AdvancedScreen));
const StudioDefaultsScreen = later(() => import("./features/advanced-settings/ui/studio-defaults-screen").then((m) => m.StudioDefaultsScreen));
const HistoryScreen = later(() => import("./features/history/ui/history-screen").then((m) => m.HistoryScreen));
const LimitsScreen = later(() => import("./features/limits/ui/limits-screen").then((m) => m.LimitsScreen));
const StoragePage = later(() => import("./widgets/storage-page").then((m) => m.StoragePage));
const ModulesPage = later(() => import("./widgets/modules-page").then((m) => m.ModulesPage));
const ListenersPage = later(() => import("./widgets/listeners-page").then((m) => m.ListenersPage));
const AudioCheckScreen = later(() => import("./features/studio/ui/audio-check-screen").then((m) => m.AudioCheckScreen));
const ReplaysScreen = later(() => import("./features/studio/ui/replays-screen").then((m) => m.ReplaysScreen));
const AuditScreen = later(() => import("./features/audit/ui/audit-screen").then((m) => m.AuditScreen));
const AppearanceScreen = later(() => import("./features/look-settings/ui/appearance-screen").then((m) => m.AppearanceScreen));
const HomepageScreen = later(() => import("./features/look-settings/ui/homepage-screen").then((m) => m.HomepageScreen));
const UpdatesScreen = later(() => import("./features/updates/ui/updates-screen").then((m) => m.UpdatesScreen));
const VoiceScreen = later(() => import("./features/voice-settings/ui/voice-screen").then((m) => m.VoiceScreen));
const PlaylistsScreen = later(() => import("./features/playlists/ui/playlists-screen").then((m) => m.PlaylistsScreen));
const ScheduleScreen = later(() => import("./features/schedule-admin/ui/schedule-screen").then((m) => m.ScheduleScreen));
const RotationScreen = later(() => import("./features/look-settings/ui/rotation-screen").then((m) => m.RotationScreen));
const StationScreen = later(() => import("./features/station-settings/ui/station-screen").then((m) => m.StationScreen));
const UsersScreen = later(() => import("./features/users/ui/users-screen").then((m) => m.UsersScreen));
const AdminOverview = later(() => import("./widgets/admin-overview").then((m) => m.AdminOverview));
const LibraryPage = later(() => import("./widgets/library-page").then((m) => m.LibraryPage));
const LivePage = later(() => import("./widgets/live-page").then((m) => m.LivePage));

/** A screen that keeps its filters or open record in the address. */
function addressed(Screen: ComponentType<Addressed>) {
  return function AddressedRoute() {
    return <Screen search={useSearch()} onNavigate={navigate} />;
  };
}
const LiveRoute = addressed(LivePage);
const HistoryRoute = addressed(HistoryScreen);
const AuditRoute = addressed(AuditScreen);
const UsersRoute = addressed(UsersScreen);
const StudioReplaysRoute = addressed(ReplaysScreen);

/** The Admin schedule; the address holds the view, the day and the open show. */
function ScheduleRoute() {
  return <ScheduleScreen search={useSearch()} onNavigate={navigate} onOpenStudio={() => navigate("/studio")} />;
}

/** Storage; the address says whether its backups are shown. */
function StorageRoute() {
  return <StoragePage search={useSearch()} onNavigate={navigate} />;
}

/** The Library; the address holds its search, filter and open track. */
function LibraryRoute() {
  return <LibraryPage search={useSearch()} onNavigate={navigate} />;
}

/** The playlists; the address says which one is open. */
function PlaylistsRoute() {
  return <PlaylistsScreen search={useSearch()} onNavigate={navigate} />;
}

/** Settings has no screen of its own: the menu entry opens its first page, which takes its place in the history. */
function SettingsStart() {
  useEffect(() => navigate("/admin/settings/station", { replace: true }), []);
  return null;
}

/** The staff screens built so far, by address. Every other staff address shows the empty frame. */
const SCREENS: Readonly<Record<string, () => ReactNode>> = {
  "/admin": () => <AdminOverview onNavigate={navigate} />,
  "/admin/playlists": () => <PlaylistsRoute />,
  "/studio": () => <LiveRoute />,
  "/studio/replays": () => <StudioReplaysRoute />,
  "/studio/audio-check": () => <AudioCheckScreen onContinue={() => navigate("/studio")} />,
  "/admin/schedule": () => <ScheduleRoute />,
  "/admin/users": () => <UsersRoute />,
  "/admin/history": () => <HistoryRoute />,
  "/admin/library": () => <LibraryRoute />,
  "/admin/settings": () => <SettingsStart />,
  "/admin/settings/station": () => <StationScreen />,
  "/admin/settings/appearance": () => <AppearanceScreen />,
  "/admin/settings/homepage": () => <HomepageScreen />,
  "/admin/settings/voice": () => <VoiceScreen />,
  "/admin/settings/updates": () => <UpdatesScreen />,
  "/admin/settings/rotation": () => <RotationScreen />,
  "/admin/settings/audit-log": () => <AuditRoute />,
  "/admin/settings/advanced": () => <AdvancedScreen />,
  "/admin/settings/studio-defaults": () => <StudioDefaultsScreen />,
  "/admin/settings/modules": () => <ModulesPage />,
  "/admin/listeners": () => <ListenersPage />,
  "/admin/settings/storage": () => <StorageRoute />,
  "/admin/settings/limits": () => <LimitsScreen />,
};

export default function StaffScreen({ path, title }: { path: string; title: string }) {
  const build = SCREENS[path];
  return build === undefined ? <FramePage title={title} /> : <>{build()}</>;
}
