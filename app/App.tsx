// First: its Back listener must be added before anything that listens for Back, and screens now load later.
import "./shared/ui/use-leave-guard";
import { lazy, Suspense, useEffect, useLayoutEffect, type ComponentType, type ReactNode } from "react";
import { SchedulePage } from "./features/schedule-public/ui/schedule-page";
import { Replays } from "./widgets/replays";
import { AuthPage } from "./widgets/auth-page";
import { ConnectPage } from "./widgets/connect-page";
import { navigate, usePathname, useSearch } from "./navigation/location";
import { CUSTOM_PAGES, type CustomPage } from "./customPages";
import { findRoute } from "./navigation/registry";
import { EmbedShell } from "./shells/embed-shell";
import { CustomFrame, FramePage, NotFoundPage } from "./shells/frame-page";
import { applyAppearance, useStation, useStationKnown } from "./entities/station/station";
import { Home } from "./widgets/home";
import { LaterPage } from "./shells/later-page";
import { ShellFrame } from "./shells/shell-frame";
import type { Addressed } from "./shared/ui/address";
import { TooltipProvider } from "./shared/ui/tooltip";

/**
 * The design showcase exists only in the development server and the browser tests. In a production build
 * `import.meta.env.DEV` is false, so this line and the showcase code are removed and the address shows "Page not found".
 */
const SHOWCASE_PATH = "/design-showcase";
const Showcase = import.meta.env.DEV ? lazy(() => import("./widgets/showcase")) : null;

/**
 * Studio, upload and Admin code is fetched only when one of their pages is opened, so a listener never downloads it
 * (ADR 0003).
 */
function later<P extends object>(load: () => Promise<ComponentType<P>>) {
  return lazy(async () => ({ default: await load() }));
}
const AdvancedScreen = later(() => import("./features/advanced-settings/ui/advanced-screen").then((m) => m.AdvancedScreen));
const StudioDefaultsScreen = later(() => import("./features/advanced-settings/ui/studio-defaults-screen").then((m) => m.StudioDefaultsScreen));
const HistoryScreen = later(() => import("./features/history/ui/history-screen").then((m) => m.HistoryScreen));
const LimitsScreen = later(() => import("./features/limits/ui/limits-screen").then((m) => m.LimitsScreen));
const StorageScreen = later(() => import("./features/storage/ui/storage-screen").then((m) => m.StorageScreen));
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
const PublicScheduleRoute = addressed(SchedulePage);

/** The Admin schedule; the address holds the view, the day and the open show. */
function ScheduleRoute() {
  return <ScheduleScreen search={useSearch()} onNavigate={navigate} onOpenStudio={() => navigate("/studio")} />;
}

/** The Library; the address holds its search, filter and open track. */
function LibraryRoute() {
  return <LibraryPage search={useSearch()} onNavigate={navigate} />;
}

/** The playlists; the address says which one is open. */
function PlaylistsRoute() {
  return <PlaylistsScreen search={useSearch()} onNavigate={navigate} />;
}

/** The public Replays; the address says which show is open. */
function ReplaysPage() {
  return <Replays search={useSearch()} onNavigate={navigate} />;
}

/** Settings has no screen of its own: the menu entry opens its first page, which takes its place in the history. */
function SettingsStart() {
  useEffect(() => navigate("/admin/settings/station", { replace: true }), []);
  return null;
}

/** The screens built so far, by address. Every other address still shows the empty frame (Phase 4 builds them one step at a time). */
const SCREENS: Readonly<Record<string, () => ReactNode>> = {
  "/": () => <Home onNavigate={navigate} />,
  "/admin": () => <AdminOverview onNavigate={navigate} />,
  "/admin/playlists": () => <PlaylistsRoute />,
  "/studio": () => <LiveRoute />,
  "/studio/replays": () => <StudioReplaysRoute />,
  "/studio/audio-check": () => <AudioCheckScreen onContinue={() => navigate("/studio")} />,
  "/admin/schedule": () => <ScheduleRoute />,
  "/schedule": () => <PublicScheduleRoute />,
  "/replays": () => <ReplaysPage />,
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
  "/admin/settings/storage": () => <StorageScreen />,
  "/admin/settings/limits": () => <LimitsScreen />,
};

function Screen({ path, title }: { path: string; title: string }) {
  const build = SCREENS[path];
  if (build === undefined) return <FramePage title={title} />;
  return (
    <LaterPage key={path} title={title}>
      {build()}
    </LaterPage>
  );
}

function titleOf(route: ReturnType<typeof findRoute>): string {
  if (route === undefined) return "Page not found";
  if (route.kind === "embed") return "Player";
  if (route.kind === "connect") return "Connect";
  return route.kind === "auth" ? route.label : route.entry.label;
}

/** The page inside the frame: one of the app's screens, one of the station's own pages, or "not found". */
function Content({ route, own }: { route: ReturnType<typeof findRoute>; own: CustomPage | undefined }) {
  if (route?.kind === "page") return <Screen path={route.entry.path} title={route.entry.label} />;
  if (own === undefined) return <NotFoundPage />;
  return (
    <CustomFrame title={own.title}>
      <own.Page />
    </CustomFrame>
  );
}

/** The addresses a person may be sent back to after signing in: screens of this app, with their query. */
function returnable(address: string): boolean {
  const kind = findRoute(address.split("?")[0] ?? "")?.kind;
  return kind === "page" || kind === "connect";
}

/** The screens outside the shells: no menu. */
function Bare({ route, stationName }: { route: Exclude<NonNullable<ReturnType<typeof findRoute>>, { kind: "page" }>; stationName: string }) {
  if (route.kind === "embed") return <EmbedShell />;
  if (route.kind === "connect") return <ConnectPage stationName={stationName} onNavigate={navigate} />;
  return <AuthPage key={route.screen} isScreen={returnable} screen={route.screen} stationName={stationName} onNavigate={navigate} />;
}

/** The app root: picks the page frame for the address. The pages are empty frames until Phase 4. */
export function App() {
  const pathname = usePathname();
  const station = useStation();
  const stationName = station.name;
  const known = useStationKnown();
  // The design showcase sets its own theme to show both, so the station's default is left alone there.
  // Before the first paint, so the colours of the last visit never show wrong for a frame.
  useLayoutEffect(() => {
    if (pathname !== SHOWCASE_PATH) applyAppearance(station, document.documentElement, findRoute(pathname)?.kind === "embed");
  }, [station, pathname]);
  const route = findRoute(pathname);
  const own = CUSTOM_PAGES.get(pathname);
  const pageTitle = own?.title ?? titleOf(route);
  useEffect(() => {
    if (known) document.title = `${pageTitle} - ${stationName}`;
  }, [pageTitle, stationName, known]);

  if (Showcase !== null && pathname === SHOWCASE_PATH) {
    return (
      <TooltipProvider>
        <Suspense fallback={null}>
          <Showcase />
        </Suspense>
      </TooltipProvider>
    );
  }

  // A first visit shows nothing for a moment rather than another name and colours.
  if (!known) return null;

  if (route !== undefined && route.kind !== "page") return <Bare route={route} stationName={stationName} />;
  return (
    <TooltipProvider>
      <ShellFrame shell={route?.shell ?? "public"} pathname={pathname}>
        <Content route={route} own={own} />
      </ShellFrame>
    </TooltipProvider>
  );
}
