/**
 * Who may see a Studio or Admin page (ux-spec section 1, "Who sees what"). This only decides what is drawn: the server
 * checks every request.
 */
import { useRef } from "react";
import { useSession } from "../../features/account/model/sessionStore";
import { shellsFor, SHELL_HOMES, type UserRole } from "../../entities/session/roles";
import { Button } from "../../shared/ui/button";
import { Skeleton } from "../../shared/ui/loading";
import { EmptyState } from "../../shared/ui/states";
import { TopBar } from "../../shared/ui/top-bar";

type ShellId = "public" | "studio" | "admin";

export type Access = "open" | "asking" | "signed-out" | "refused";

const opens = (role: UserRole, shell: Exclude<ShellId, "public">, forManagers: boolean): boolean =>
  shellsFor(role).some(({ path }) => path === SHELL_HOMES[shell]) || (role === "manager" && forManagers);

/** The signed-in role, else the one last seen on this same page. */
const roleHere = (now: UserRole | null, seen: { role: UserRole; pathname: string } | null, pathname: string): UserRole | null => now ?? (seen?.pathname === pathname ? seen.role : null);

/**
 * A session that ends while a page is open leaves the page as it is, so typed text can still be copied (ux-spec 3.6):
 * the last role seen keeps counting for that page only. When the session read fails, the page shows and the server does the refusing.
 */
/** `forManagers`: this Admin page is one a Music manager has too. */
export function useShellAccess(shell: ShellId, pathname: string, forManagers = false): Access {
  const session = useSession({ onlyIfHinted: shell === "public" });
  const seen = useRef<{ role: UserRole; pathname: string } | null>(null);
  const failed = useRef(false);
  if (session.status === "signed-in") seen.current = { role: session.role, pathname };
  if (session.status === "unavailable") failed.current = true;
  if (session.status === "signed-out") failed.current = false;
  if (shell === "public") return "open";
  const role = roleHere(session.status === "signed-in" ? session.role : null, seen.current, pathname);
  if (role !== null) return opens(role, shell, forManagers) ? "open" : "refused";
  if (session.status === "signed-out") return "signed-out";
  // A screen that mounts may ask again. After a failed read it stays up meanwhile, or it would mount and ask for ever.
  return failed.current ? "open" : "asking";
}

/** Whose menu to draw: the signed-in role, or what the shell being opened asks for while that is still being asked. */
export function useStaffRole(shell: ShellId): UserRole {
  const session = useSession({ onlyIfHinted: shell === "public" });
  const last = useRef<UserRole | null>(null);
  if (session.status === "signed-in") last.current = session.role;
  return last.current ?? (shell === "admin" ? "admin" : "dj");
}

/** What stands in the page's place when it may not show. */
export function NoAccess({ access, onSignIn }: { access: Exclude<Access, "open">; onSignIn: () => void }) {
  if (access === "asking") {
    return (
      <div role="status" aria-label="Loading" className="flex min-w-0 flex-col gap-2 p-4 tablet:p-6">
        <Skeleton className="h-touch w-full" />
      </div>
    );
  }
  return (
    <>
      <TopBar title={access === "signed-out" ? "Sign in" : "Not available"} />
      <div className="min-w-0 p-4 tablet:p-6">
        {access === "signed-out" ? (
          <EmptyState title="Sign in to open this page." action={<Button variant="primary" onClick={onSignIn}>Sign in</Button>}>
            You need an account for it.
          </EmptyState>
        ) : (
          <EmptyState title="Your account cannot open this page.">Use the menu to go somewhere else.</EmptyState>
        )}
      </div>
    </>
  );
}
