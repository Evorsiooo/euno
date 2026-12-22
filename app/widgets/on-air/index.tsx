/**
 * The On air bar as a widget, so every shell can hold it in the `studio.session` slot (a shell may not import
 * features). The Studio's code comes with it, so a listener's page never asks for it: only a browser that has signed
 * in, or that is on a Studio or Admin page, loads the bar.
 */
import { lazy, Suspense } from "react";
import { hasSignedInHint } from "../../entities/session/hint";

const Bar = lazy(() => import("../../features/studio/ui/on-air-bar").then((m) => ({ default: m.OnAirBar })));

/** Once wanted it stays for the visit, so a browser that keeps nothing still has the bar after leaving the Studio. */
let wanted = false;

export function OnAirBar(props: { showReturn: boolean; onReturn: () => void }) {
  wanted ||= hasSignedInHint() || /^\/(studio|admin)(\/|$)/.test(window.location.pathname);
  if (!wanted) return null;
  return (
    <Suspense fallback={null}>
      <Bar {...props} />
    </Suspense>
  );
}
