import type { MouseEvent, ReactNode } from "react";
import { homeFor, SHELL_HOMES, shellsFor, type UserRole } from "../../../entities/session/roles";
import { Button, IconButton } from "../../../shared/ui/button";
import { askToLeave } from "../../../shared/ui/unsaved";
import { NavItem } from "../../../shared/ui/nav-item";
import { Skeleton } from "../../../shared/ui/loading";
import { signOut, useSession } from "../model/sessionStore";
import { SettingsDialog } from "./settings-dialog";

const ROLE_LABEL: Record<UserRole, string> = { admin: "Admin", manager: "Music manager", dj: "DJ", listener: "Listener" };

function Link({ label, path, onNavigate, className }: { label: string; path: string; onNavigate: (path: string) => void; className?: string }) {
  const go = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onNavigate(path);
  };
  return (
    <NavItem href={path} onClick={go} className={className}>
      <span className="min-w-0 break-anywhere">{label}</span>
    </NavItem>
  );
}

// Module parts are about staff work: a listener is not offered them, so opening the panel asks the server nothing extra.
const staffOnly = (role: UserRole, part: ReactNode) => (role === "listener" ? undefined : part);

/**
 * The account menu (ux-spec section 1): who is signed in, the way into the panel or back to the public site, Your settings and Sign out.
 * Signed out, it is one "Sign in" link. `compact` is the Public site's account drawer, without the name row. The server checks every request; what shows here is only a convenience.
 */
export function AccountMenu({ onNavigate, compact = false, current = "public", settingsExtra }: { settingsExtra?: ReactNode; onNavigate: (path: string) => void; compact?: boolean; current?: keyof typeof SHELL_HOMES }) {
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
  const extra = staffOnly(session.role, settingsExtra);
  const leave = () => {
    askToLeave(() => void signOut().then(() => onNavigate("/sign-in")));
  };
  // Studio and Admin are one panel, so there is one way into it and one way back to the public site.
  const panel = homeFor(session.role);
  const others = current === "public" ? (panel === SHELL_HOMES.public ? [] : shellsFor(session.role).filter((shell) => shell.path === panel)) : shellsFor(session.role).filter((shell) => shell.path === SHELL_HOMES.public);
  if (compact) {
    return (
      <nav aria-label="Account" className="flex min-w-0 flex-col items-stretch gap-0.5">
        {others.map((shell) => (
          // The same weight and colour as the two buttons under it, so the three read as one list.
          <Link key={shell.path} label={shell.label} path={shell.path} onNavigate={onNavigate} className="!font-semibold" />
        ))}
        <SettingsDialog account={session} extra={extra} labelled />
        <Button variant="quiet" className="!justify-start !px-3" onClick={leave}>
          Sign out
        </Button>
      </nav>
    );
  }
  const name = session.username ?? "Signed in";
  return (
    <nav aria-label="Account" className="flex min-w-0 flex-col gap-0.5">
      {others.map((shell) => (
        <Link key={shell.path} label={shell.label} path={shell.path} onNavigate={onNavigate} />
      ))}
      <div className="flex min-w-0 items-center gap-2 px-1 pt-2">
        {session.pictureUrl ? (
          <img src={session.pictureUrl} alt="" className="size-7 shrink-0 rounded-pill object-cover" />
        ) : (
          <span aria-hidden="true" className="flex size-7 shrink-0 items-center justify-center rounded-pill bg-surface text-caption font-bold text-fg-muted uppercase">
            {name.slice(0, 1)}
          </span>
        )}
        <p className="min-w-0 flex-1">
          <span className="block truncate text-body font-semibold text-fg">{name}</span>
          <span className="block text-caption break-anywhere text-fg-muted">{ROLE_LABEL[session.role]}</span>
        </p>
        <SettingsDialog account={session} extra={extra} />
        <IconButton label="Sign out" title="Sign out" icon="signout" className="min-h-8 w-8 min-w-8" onClick={leave} />
      </div>
    </nav>
  );
}
