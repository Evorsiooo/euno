import type { MouseEvent } from "react";
import { shellsFor, type UserRole } from "../../../entities/session/roles";
import { Button } from "../../../shared/ui/button";
import { NavItem } from "../../../shared/ui/nav-item";
import { Skeleton } from "../../../shared/ui/loading";
import { signOut, useSession } from "../model/sessionStore";
import { ChangePasswordDialog } from "./change-password-dialog";

const ROLE_LABEL: Record<UserRole, string> = { admin: "Admin", dj: "DJ", listener: "Listener" };

function Link({ label, path, onNavigate }: { label: string; path: string; onNavigate: (path: string) => void }) {
  const go = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onNavigate(path);
  };
  return (
    <NavItem href={path} onClick={go}>
      <span className="min-w-0 break-anywhere">{label}</span>
    </NavItem>
  );
}

/**
 * The account menu (ux-spec section 1): who is signed in, the other shells that role may open, Change password and Sign out.
 * Signed out, it is one "Sign in" link. `compact` is the Public footer: one wrapping row with the other shells and Sign out only. The server checks every request; what shows here is only a convenience.
 */
export function AccountMenu({ onNavigate, compact = false }: { onNavigate: (path: string) => void; compact?: boolean }) {
  const session = useSession({ onlyIfHinted: compact });
  if (session.status === "unknown") {
    return <Skeleton className="h-touch w-full" />;
  }
  if (session.status !== "signed-in") {
    return (
      <nav aria-label="Account" className="flex min-w-0 flex-col gap-1">
        <Link label="Sign in" path="/sign-in" onNavigate={onNavigate} />
      </nav>
    );
  }
  const leave = () => {
    void signOut().then(() => onNavigate("/sign-in"));
  };
  if (compact) {
    return (
      <nav aria-label="Account" className="flex min-w-0 flex-wrap items-center gap-1">
        {shellsFor(session.role)
          .filter((shell) => shell.path !== "/")
          .map((shell) => (
            <Link key={shell.path} label={shell.label} path={shell.path} onNavigate={onNavigate} />
          ))}
        <Button variant="quiet" onClick={leave}>
          Sign out
        </Button>
      </nav>
    );
  }
  return (
    <nav aria-label="Account" className="flex min-w-0 flex-col gap-1">
      <p className="min-w-0 px-3 py-1 text-caption break-anywhere text-fg-muted">
        <span className="font-semibold text-fg">{session.username ?? "Signed in"}</span> · {ROLE_LABEL[session.role]}
      </p>
      {shellsFor(session.role).map((shell) => (
        <Link key={shell.path} label={shell.label} path={shell.path} onNavigate={onNavigate} />
      ))}
      {session.username === null ? null : <ChangePasswordDialog />}
      <Button variant="quiet" className="justify-start border border-transparent px-3! font-medium" onClick={leave}>
        Sign out
      </Button>
    </nav>
  );
}
