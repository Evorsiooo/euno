import { lazy, Suspense, useEffect, useRef, type ReactNode } from "react";
import { AdvancedScreen } from "./features/advanced-settings/ui/advanced-screen";
import { StudioDefaultsScreen } from "./features/advanced-settings/ui/studio-defaults-screen";
import { HistoryScreen } from "./features/history/ui/history-screen";
import { LimitsScreen } from "./features/limits/ui/limits-screen";
import { StorageScreen } from "./features/storage/ui/storage-screen";
import { ModulesScreen } from "./features/modules-page/ui/modules-screen";
import { useSession } from "./features/account/model/sessionStore";
import { AudioCheckScreen } from "./features/studio/ui/audio-check-screen";
import { LiveScreen } from "./features/studio/ui/live-screen";
import { ReplaysScreen } from "./features/studio/ui/replays-screen";
import { StudioSchedule } from "./widgets/studio-schedule";
import { AuditScreen } from "./features/audit/ui/audit-screen";
import { OverviewScreen } from "./features/setup/ui/overview-screen";
import { StationNow } from "./widgets/overview";
import { AppearanceScreen } from "./features/look-settings/ui/appearance-screen";
import { HomepageScreen } from "./features/look-settings/ui/homepage-screen";
import { UpdateNotice } from "./features/updates/ui/update-notice";
import { UpdatesScreen } from "./features/updates/ui/updates-screen";
import { VoiceScreen } from "./features/voice-settings/ui/voice-screen";
import { PlaylistsScreen } from "./features/playlists/ui/playlists-screen";
import { ScheduleScreen } from "./features/schedule-admin/ui/schedule-screen";
import { SchedulePage } from "./features/schedule-public/ui/schedule-page";
import { Replays } from "./widgets/replays";
import { RotationScreen } from "./features/look-settings/ui/rotation-screen";
import { StationScreen } from "./features/station-settings/ui/station-screen";
import { UsersScreen } from "./features/users/ui/users-screen";
import { LibraryScreen } from "./features/library/ui/library-screen";
import { useUploadQueue } from "./features/library-upload/model/useUploadQueue";
import { AddTracksButton, DropArea, UploadPanel } from "./features/library-upload/ui/upload-panel";
import { AuthPage } from "./widgets/auth-page";
import { navigate, usePathname, useSearch } from "./navigation/location";
import { findRoute } from "./navigation/registry";
import { EmbedShell } from "./shells/embed-shell";
import { FramePage, NotFoundPage } from "./shells/frame-page";
import { applyAppearance, useStation } from "./entities/station/station";
import { Home } from "./widgets/home";
import { ShellFrame } from "./shells/shell-frame";
import { TooltipProvider } from "./shared/ui/tooltip";

/**
 * The design showcase exists only in the development server and the browser tests. In a production build
 * `import.meta.env.DEV` is false, so this line and the showcase code are removed and the address shows "Page not found".
 */
const SHOWCASE_PATH = "/design-showcase";
const Showcase = import.meta.env.DEV ? lazy(() => import("./widgets/showcase")) : null;

/** The Library with its Add tracks flow: the button, the progress panel and file drops share one upload queue, and added tracks refresh the table. */
function LibraryPage() {
  const reload = useRef<(() => void) | null>(null);
  const queue = useUploadQueue(() => reload.current?.());
  return (
    <DropArea onChoose={queue.add}>
      <LibraryScreen
        reloadRef={reload}
        addTracks={<AddTracksButton onChoose={queue.add} />}
        uploads={<UploadPanel rows={queue.rows} reports={queue.reports} onRetry={queue.retry} onRetryAll={queue.retryAll} onCancel={queue.cancel} onClear={queue.clear} />}
      />
    </DropArea>
  );
}

/** The public Replays; the address says which show is open. */
function ReplaysPage() {
  return <Replays search={useSearch()} onNavigate={navigate} />;
}

/** The Live page. Only an admin is offered "Take over"; the server checks it again. */
function LivePage() {
  const session = useSession();
  const signedIn = session.status === "signed-in" ? session : null;
  return <LiveScreen isAdmin={signedIn?.role === "admin"} name={signedIn?.username ?? "You"} schedule={<StudioSchedule onNavigate={navigate} />} />;
}

/** The screens built so far, by address. Every other address still shows the empty frame (Phase 4 builds them one step at a time). */
const SCREENS: Readonly<Record<string, () => ReactNode>> = {
  "/": () => <Home onNavigate={navigate} />,
  "/admin": () => <OverviewScreen onNavigate={navigate} notice={<UpdateNotice onNavigate={navigate} />} station={<StationNow onNavigate={navigate} />} />,
  "/admin/playlists": () => <PlaylistsScreen />,
  "/studio": () => <LivePage />,
  "/studio/replays": () => <ReplaysScreen />,
  "/studio/audio-check": () => <AudioCheckScreen onContinue={() => navigate("/studio")} />,
  "/admin/schedule": () => <ScheduleScreen onOpenStudio={() => navigate("/studio")} />,
  "/schedule": () => <SchedulePage />,
  "/replays": () => <ReplaysPage />,
  "/admin/users": () => <UsersScreen />,
  "/admin/history": () => <HistoryScreen />,
  "/admin/library": () => <LibraryPage />,
  "/admin/settings/station": () => <StationScreen />,
  "/admin/settings/appearance": () => <AppearanceScreen />,
  "/admin/settings/homepage": () => <HomepageScreen />,
  "/admin/settings/voice": () => <VoiceScreen />,
  "/admin/settings/updates": () => <UpdatesScreen />,
  "/admin/settings/rotation": () => <RotationScreen />,
  "/admin/settings/audit-log": () => <AuditScreen />,
  "/admin/settings/advanced": () => <AdvancedScreen />,
  "/admin/settings/studio-defaults": () => <StudioDefaultsScreen />,
  "/admin/settings/modules": () => <ModulesScreen />,
  "/admin/settings/storage": () => <StorageScreen />,
  "/admin/settings/limits": () => <LimitsScreen />,
};

function Screen({ path, title }: { path: string; title: string }) {
  const build = SCREENS[path];
  return build === undefined ? <FramePage title={title} /> : build();
}

function titleOf(route: ReturnType<typeof findRoute>): string {
  if (route === undefined) return "Page not found";
  if (route.kind === "embed") return "Player";
  return route.kind === "auth" ? route.label : route.entry.label;
}

/** The app root: picks the page frame for the address. The pages are empty frames until Phase 4. */
export function App() {
  const pathname = usePathname();
  const station = useStation();
  const stationName = station.name;
  // The design showcase sets its own theme to show both, so the station's default is left alone there.
  useEffect(() => {
    if (pathname !== SHOWCASE_PATH) applyAppearance(station, document.documentElement, findRoute(pathname)?.kind === "embed");
  }, [station, pathname]);
  const route = findRoute(pathname);
  const pageTitle = titleOf(route);
  useEffect(() => {
    document.title = `${pageTitle} - ${stationName}`;
  }, [pageTitle, stationName]);

  if (Showcase !== null && pathname === SHOWCASE_PATH) {
    return (
      <TooltipProvider>
        <Suspense fallback={null}>
          <Showcase />
        </Suspense>
      </TooltipProvider>
    );
  }

  if (route?.kind === "embed") {
    return <EmbedShell />;
  }
  if (route?.kind === "auth") {
    return <AuthPage key={route.screen} isScreen={(path) => findRoute(path)?.kind === "page"} screen={route.screen} stationName={stationName} onNavigate={navigate} />;
  }
  return (
    <TooltipProvider>
      <ShellFrame shell={route?.shell ?? "public"} pathname={pathname}>
        {route === undefined ? <NotFoundPage /> : <Screen path={route.entry.path} title={route.entry.label} />}
      </ShellFrame>
    </TooltipProvider>
  );
}
