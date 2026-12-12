import { lazy, Suspense } from "react";
import { usePathname } from "./navigation/location";
import { findRoute } from "./navigation/registry";
import { EmbedShell } from "./shells/embed-shell";
import { FramePage, NotFoundPage } from "./shells/frame-page";
import { ShellFrame } from "./shells/shell-frame";
import { TooltipProvider } from "./shared/ui/tooltip";

/**
 * The design showcase exists only in the development server and the browser tests. In a production build
 * `import.meta.env.DEV` is false, so this line and the showcase code are removed and the address shows "Page not found".
 */
const SHOWCASE_PATH = "/design-showcase";
const Showcase = import.meta.env.DEV ? lazy(() => import("./widgets/showcase")) : null;

/** The app root: picks the page frame for the address. The pages are empty frames until Phase 4. */
export function App() {
  const pathname = usePathname();

  if (Showcase !== null && pathname === SHOWCASE_PATH) {
    return (
      <TooltipProvider>
        <Suspense fallback={null}>
          <Showcase />
        </Suspense>
      </TooltipProvider>
    );
  }

  const route = findRoute(pathname);
  if (route?.kind === "embed") {
    return <EmbedShell />;
  }
  return (
    <TooltipProvider>
      <ShellFrame shell={route?.shell ?? "public"} pathname={pathname}>
        {route === undefined ? <NotFoundPage /> : <FramePage title={route.entry.label} />}
      </ShellFrame>
    </TooltipProvider>
  );
}
