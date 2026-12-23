import { useEffect } from "react";
import { useSession } from "../../features/account/model/sessionStore";
import { Skeleton } from "../../shared/ui/loading";
import { PlainScreen } from "../../shared/ui/plain-screen";
import { ModuleSlot } from "../module-slot";

/**
 * Where an AI app sends a person to allow it in, or to add a picture it asked for (ux-spec 9). The `mcp` module
 * draws the inside; this part makes sure somebody is signed in first.
 */
export function ConnectPage({ stationName, onNavigate }: { stationName: string; onNavigate: (path: string) => void }) {
  const { status } = useSession();
  useEffect(() => {
    if (status === "signed-out") onNavigate(`/sign-in?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
  }, [status, onNavigate]);
  return (
    <PlainScreen stationName={stationName}>
      {status === "signed-in" ? <ModuleSlot id="connect.screen" bare empty={<p className="text-fg">This station does not take connections from apps.</p>} /> : null}
      {status === "unknown" ? <Skeleton className="h-touch w-full" /> : null}
      {status === "unavailable" ? <p className="text-fg">Could not load this. Reload the page to try again.</p> : null}
    </PlainScreen>
  );
}
