import { useEffect, useState } from "react";
import { homeFor } from "../../entities/session/roles";
import { useSession } from "../../features/account/model/sessionStore";
import { takeReturn } from "../../features/auth/model/useExternalSignIn";
import { AuthScreens, type AuthScreensProps } from "../../features/auth/ui/auth-screens";

/** What the address said when the screen opened. */
function arrival(isScreen: (path: string) => boolean) {
  const query = new URLSearchParams(window.location.search);
  const next = query.get("next");
  return {
    // Only a screen of this app: anything else in the address is ignored.
    returnTo: next !== null && isScreen(next) ? next : null,
    failed: query.has("failed"),
    done: query.has("done"),
    // After "#", so it is never sent to a server or written to its logs.
    token: new URLSearchParams(window.location.hash.slice(1)).get("token"),
  };
}

/** Back from an outside provider: ask who is signed in and go to the screen they came from, or their role's home. */
function Arrived({ onNavigate, isScreen }: Pick<AuthPageProps, "onNavigate" | "isScreen">) {
  const session = useSession();
  const [returnTo] = useState(takeReturn);
  useEffect(() => {
    if (session.status === "signed-in") onNavigate(returnTo !== null && isScreen(returnTo) ? returnTo : homeFor(session.role));
    else if (session.status !== "unknown") onNavigate("/sign-in");
  }, [session, onNavigate, returnTo, isScreen]);
  return null;
}

type AuthPageProps = Pick<AuthScreensProps, "screen" | "stationName" | "onNavigate"> & { readonly isScreen: (path: string) => boolean };

export function AuthPage({ screen, stationName, onNavigate, isScreen }: AuthPageProps) {
  const [{ returnTo, failed, done, token }] = useState(() => arrival(isScreen));
  // The token leaves the address bar at once, so it is not kept in history or copied with the link.
  useEffect(() => {
    if (token !== null) window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
  }, [token]);
  if (done && screen === "sign-in") return <Arrived onNavigate={onNavigate} isScreen={isScreen} />;
  return <AuthScreens screen={screen} stationName={stationName} onNavigate={onNavigate} returnTo={returnTo} externalFailed={failed} handoffToken={token} />;
}
