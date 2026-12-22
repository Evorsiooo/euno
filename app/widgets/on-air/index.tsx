/**
 * The On air bar as a widget, so every shell can hold it in the `studio.session` slot (a shell may not import
 * features). The Studio's code comes with it, so a listener's page does not ask for it: only a browser that may be a
 * DJ's or an admin's, or that is on a Studio or Admin page, loads the bar. If it cannot be fetched the rest of the
 * page stays, with a line saying so.
 */
import { Component, lazy, Suspense, type ReactNode } from "react";
import { mayUseStudio } from "../../entities/session/hint";
import { Button } from "../../shared/ui/button";

const Bar = lazy(() => import("../../features/studio/ui/on-air-bar").then((m) => ({ default: m.OnAirBar })));

class BarBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div data-onair className="sticky top-0 z-3 flex h-bar min-w-0 items-center gap-3 border-b border-line bg-warn-soft px-3 tablet:px-5">
        <p role="status" className="min-w-0 truncate text-caption font-semibold">Some controls could not load.</p>
        <Button variant="secondary" className="ml-auto shrink-0" onClick={() => window.location.reload()}>
          Reload
        </Button>
      </div>
    );
  }
}

/** Once wanted it stays for the visit, so a browser that keeps nothing still has the bar after leaving the Studio. */
let wanted = false;

export function OnAirBar(props: { showReturn: boolean; onReturn: () => void }) {
  wanted ||= mayUseStudio() || /^\/(studio|admin)(\/|$)/.test(window.location.pathname);
  if (!wanted) return null;
  return (
    <BarBoundary>
      <Suspense fallback={null}>
        <Bar {...props} />
      </Suspense>
    </BarBoundary>
  );
}
