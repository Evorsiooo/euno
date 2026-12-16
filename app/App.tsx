import { lazy, Suspense, useEffect } from "react";
import { UsersScreen } from "./features/users/ui/users-screen";
import { AuthScreens } from "./features/auth/ui/auth-screens";
import { navigate, usePathname } from "./navigation/location";
import { findRoute } from "./navigation/registry";
import { EmbedShell } from "./shells/embed-shell";
import { FramePage, NotFoundPage } from "./shells/frame-page";
import { ShellFrame, STATION_NAME } from "./shells/shell-frame";
import { TooltipProvider } from "./shared/ui/tooltip";

/**
 * The design showcase exists only in the development server and the browser tests. In a production build
 * `import.meta.env.DEV` is false, so this line and the showcase code are removed and the address shows "Page not found".
 */
const SHOWCASE_PATH = "/design-showcase";
const Showcase = import.meta.env.DEV ? lazy(() => import("./widgets/showcase")) : null;

function titleOf(route: ReturnType<typeof findRoute>): string {
  if (route === undefined) return "Page not found";
  if (route.kind === "embed") return "Player";
  return route.kind === "auth" ? route.label : route.entry.label;
}

/** The app root: picks the page frame for the address. The pages are empty frames until Phase 4. */
export function App() {
  const pathname = usePathname();
  const route = findRoute(pathname);
  const pageTitle = titleOf(route);
  useEffect(() => {
    document.title = `${pageTitle} - ${STATION_NAME}`;
  }, [pageTitle]);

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
    return <AuthScreens screen={route.screen} stationName={STATION_NAME} onNavigate={navigate} />;
  }
  return (
    <TooltipProvider>
      <ShellFrame shell={route?.shell ?? "public"} pathname={pathname}>
        {route === undefined ? <NotFoundPage /> : route.entry.path === "/admin/users" ? <UsersScreen /> : <FramePage title={route.entry.label} />}
      </ShellFrame>
    </TooltipProvider>
  );
}
