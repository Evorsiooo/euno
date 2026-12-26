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
import { isStaffAddress } from "./navigation/staffAddress";
import { EmbedShell } from "./shells/embed-shell";
import { CustomFrame, FramePage, NotFoundPage } from "./shells/frame-page";
import { applyAppearance, useStation, useStationKnown } from "./entities/station/station";
import { useFavicon } from "./entities/station/favicon";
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
 * Studio, upload and Admin screens are fetched only at their own addresses, so a listener never downloads them
 * (ADR 0003). This one import is the door `scripts/check-listener-bundles.mjs` lets through.
 */
const StaffScreen = lazy(() => import("./staffScreens"));

/** A screen that keeps its filters or open record in the address. */
function addressed(Screen: ComponentType<Addressed>) {
  return function AddressedRoute() {
    return <Screen search={useSearch()} onNavigate={navigate} />;
  };
}
const PublicScheduleRoute = addressed(SchedulePage);

/** The public Replays; the address says which show is open. */
function ReplaysPage() {
  return <Replays search={useSearch()} onNavigate={navigate} />;
}

/** The public screens, by address. */
const SCREENS: Readonly<Record<string, () => ReactNode>> = {
  "/": () => <Home onNavigate={navigate} />,
  "/schedule": () => <PublicScheduleRoute />,
  "/replays": () => <ReplaysPage />,
};

function Screen({ path, title }: { path: string; title: string }) {
  const build = isStaffAddress(path) ? () => <StaffScreen path={path} title={title} /> : SCREENS[path];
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
  useFavicon(station.logoUrl, station.logoDarkUrl);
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
