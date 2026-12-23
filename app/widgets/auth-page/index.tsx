import { useEffect, useState } from "react";
import { homeFor } from "../../entities/session/roles";
import { askSession, useSession } from "../../features/account/model/sessionStore";
import { hasSignedInHint } from "../../entities/session/hint";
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

type AuthPageProps = Pick<AuthScreensProps, "screen" | "stationName"> & {
  readonly onNavigate: (path: string, options?: { readonly replace?: boolean }) => void;
  readonly isScreen: (path: string) => boolean;
};

/**
 * Someone already signed in has no use for the sign-in form. The server is asked, as a session may have ended since this
 * page last heard of it; a browser that remembers no sign-in asks nothing.
 */
function useSendOn(active: boolean, returnTo: string | null, onNavigate: AuthPageProps["onNavigate"]): void {
  useEffect(() => {
    if (!active || !hasSignedInHint()) return;
    let left = false;
    void askSession().then((session) => {
      if (!left && session.status === "signed-in") onNavigate(returnTo ?? homeFor(session.role), { replace: true });
    });
    return () => {
      left = true;
    };
  }, [active, returnTo, onNavigate]);
}

export function AuthPage({ screen, stationName, onNavigate, isScreen }: AuthPageProps) {
  const [{ returnTo, failed, done, token }] = useState(() => arrival(isScreen));
  // The token leaves the address bar at once, so it is not kept in history or copied with the link.
  useEffect(() => {
    if (token !== null) window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
  }, [token]);
  // Not with a hand-over from another site: that may be for a different account, and its token must not be dropped.
  useSendOn(screen === "sign-in" && !done && token === null, returnTo, onNavigate);
  if (done && screen === "sign-in") return <Arrived onNavigate={onNavigate} isScreen={isScreen} />;
  return <AuthScreens screen={screen} stationName={stationName} onNavigate={onNavigate} returnTo={returnTo} externalFailed={failed} handoffToken={token} />;
}
