import type { MouseEvent } from "react";
import { shellsFor, type UserRole } from "../../../entities/session/roles";
import { Button, IconButton } from "../../../shared/ui/button";
import { Icon } from "../../../shared/ui/icons";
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
  const name = session.username ?? "Signed in";
  return (
    <nav aria-label="Account" className="flex min-w-0 flex-col gap-0.5">
      {shellsFor(session.role)
        .filter((shell) => shell.path !== "/")
        .map((shell) => (
          <Link key={shell.path} label={shell.label} path={shell.path} onNavigate={onNavigate} />
        ))}
      <div className="flex min-w-0 items-center gap-2 px-1 pt-2">
        <span aria-hidden="true" className="flex size-7 shrink-0 items-center justify-center rounded-pill bg-surface text-caption font-bold text-fg-muted uppercase">
          {name.slice(0, 1)}
        </span>
        <p className="min-w-0 flex-1">
          <span className="block truncate text-body font-semibold text-fg">{name}</span>
          <span className="block truncate text-caption text-fg-muted">{ROLE_LABEL[session.role]}</span>
        </p>
        <a
          href="/"
          aria-label="Public site"
          title="Public site"
          className="flex size-8 shrink-0 items-center justify-center rounded-control text-fg-muted hover:bg-control-hover hover:text-fg"
          onClick={(event) => {
            if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            onNavigate("/");
          }}
        >
          <Icon name="external" className="size-4" />
        </a>
        {session.username === null ? null : <ChangePasswordDialog />}
        <IconButton label="Sign out" title="Sign out" icon="signout" className="min-h-8 w-8 min-w-8" onClick={leave} />
      </div>
    </nav>
  );
}
