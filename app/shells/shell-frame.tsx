import { useState, type ReactNode } from "react";
import { useStation } from "../entities/station/station";
import { NAVIGATION, type NavEntry, type ShellId } from "../navigation/registry";
import { Drawer } from "../shared/ui/drawer";
import { IconButton } from "../shared/ui/button";
import { navigate } from "../navigation/location";
import { AccountMenu } from "../widgets/account-menu";
import { PlayerBar } from "../widgets/player";
import { NavLink } from "./nav-link";
import { Slot } from "./slot";

function isInside(pathname: string, entry: NavEntry): boolean {
  return pathname === entry.path || pathname.startsWith(`${entry.path}/`);
}

/** The menu of one shell: one flat list, with the second level shown under the entry the person is inside. */
function ShellNav({ shell, pathname, onNavigate }: { shell: ShellId; pathname: string; onNavigate?: () => void }) {
  return (
    <nav aria-label="Main" className="flex min-w-0 flex-col gap-1 p-3">
      {NAVIGATION[shell].map((entry) => (
        <div key={entry.id} className="flex min-w-0 flex-col gap-1">
          <NavLink path={entry.path} label={entry.label} current={pathname === entry.path} onNavigate={onNavigate} />
          {entry.children !== undefined && isInside(pathname, entry)
            ? entry.children.map((child) => (
                <NavLink key={child.id} path={child.path} label={child.label} current={pathname === child.path} indent onNavigate={onNavigate} />
              ))
            : null}
        </div>
      ))}
    </nav>
  );
}

/**
 * The outer frame shared by the Public, Studio and Admin shells: a side menu from tablet width, a header with a
 * drawer menu on a phone, the page, and the empty slots where the persistent controllers will mount.
 * One component serves all three shells, so moving between shells does not recreate the slots (a live broadcast
 * must survive that). The slots are not inside the changing page.
 */
export function ShellFrame({ shell, pathname, children }: { shell: ShellId; pathname: string; children: ReactNode }) {
  const { name: stationName } = useStation();
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <div className="flex min-h-dvh min-w-0 flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-10 focus:rounded-control focus:border focus:border-line-strong focus:bg-surface focus:px-4 focus:py-3 focus:font-semibold"
      >
        Skip to content
      </a>
      <Slot id="studio.session" />
      <div className="flex min-w-0 flex-1">
        <aside className="sticky top-0 hidden h-dvh w-56 shrink-0 flex-col overflow-y-auto border-r border-line bg-canvas tablet:flex">
          <p data-testid="brand-row" className="flex min-h-bar shrink-0 items-center py-2 border-b border-line px-4 text-title font-semibold break-anywhere font-display">{stationName}</p>
          <div className="flex-1">
            <ShellNav shell={shell} pathname={pathname} />
          </div>
          {shell === "public" ? null : (
            <Slot id="shell.account" className="border-t border-line p-3">
              <AccountMenu onNavigate={navigate} />
            </Slot>
          )}
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex min-w-0 items-center gap-3 border-b border-line bg-canvas px-4 py-2 tablet:hidden">
            <Drawer trigger={<IconButton label="Open menu" icon="menu" variant="secondary" />} title={stationName} closeLabel="Close menu" open={menuOpen} onOpenChange={setMenuOpen}>
              <ShellNav shell={shell} pathname={pathname} onNavigate={() => setMenuOpen(false)} />
              {shell === "public" ? null : (
                <div className="border-t border-line p-3">
                  <AccountMenu onNavigate={(path) => { setMenuOpen(false); navigate(path); }} />
                </div>
              )}
            </Drawer>
            <p className="min-w-0 text-title font-semibold break-anywhere font-display">{stationName}</p>
          </header>
          <main id="main" tabIndex={-1} className="flex min-w-0 flex-1 flex-col outline-none">
            {children}
          </main>
          {shell === "public" ? (
            <footer className="flex min-w-0 border-t border-line px-4 py-2">
              <AccountMenu onNavigate={navigate} compact />
            </footer>
          ) : null}
          {shell === "public" ? (
            <Slot id="player.bar">
              <PlayerBar />
            </Slot>
          ) : null}
        </div>
      </div>
    </div>
  );
}
