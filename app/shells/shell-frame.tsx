import { Fragment, useState, type ReactNode } from "react";
import { useStation } from "../entities/station/station";
import { menuOf, staffMenu, MANAGER_PAGES, NAVIGATION, type NavEntry, type ShellId } from "../navigation/registry";
import { ConsentQuestion, ModuleSlot, useFilledSlots } from "../widgets/module-slot";
import { Drawer } from "../shared/ui/drawer";
import { IconButton } from "../shared/ui/button";
import { navigate } from "../navigation/location";
import { AccountMenu } from "../widgets/account-menu";
import { SessionEnded } from "../widgets/session-ended";
import { NoAccess, useShellAccess, useStaffRole } from "../widgets/shell-access";
import { useFocusAfterRemoval } from "../shared/ui/use-focus-after-removal";
import { useFocusInSight } from "../shared/ui/use-focus-in-sight";
import { UnsavedPrompt } from "../shared/ui/unsaved";
import { SaveDock } from "../shared/ui/save-bar";
import { OnAirBar } from "../widgets/on-air";
import { PlayerBar } from "../widgets/player";
import { NavLink } from "./nav-link";
import { PublicCorner } from "./public-corner";
import { NavGroup } from "../shared/ui/nav-item";
import { cx } from "../shared/ui/cx";
import { Slot } from "./slot";
import { StationBrand } from "../shared/ui/station-brand";

function isInside(pathname: string, entry: NavEntry): boolean {
  return pathname === entry.path || pathname.startsWith(`${entry.path}/`);
}

/** The menu of one shell, in groups. `children` also lists the second level under the entry the person is inside (the phone menu). */
function ShellNav({ shell, pathname, children = false, onNavigate }: { shell: ShellId; pathname: string; children?: boolean; onNavigate?: () => void }) {
  const filled = useFilledSlots();
  const role = useStaffRole(shell);
  const menu = shell === "public" ? menuOf(shell, filled) : staffMenu(role, filled);
  return (
    <nav aria-label="Main" className="flex min-w-0 flex-col gap-0.5 px-2 py-2">
      {menu.map((entry, i) => (
        <div key={entry.path} className="flex min-w-0 flex-col gap-0.5">
          {entry.group !== undefined && entry.group !== menu[i - 1]?.group ? <NavGroup label={entry.group} first={i === 0} /> : null}
          <NavLink path={entry.path} label={entry.label} current={pathname === entry.path || (!children && entry.children !== undefined && isInside(pathname, entry))} onNavigate={onNavigate} />
          {children && entry.children !== undefined && isInside(pathname, entry)
            ? entry.children.map((child, at, all) => (
                <Fragment key={child.id}>
                  {child.group !== undefined && child.group !== all[at - 1]?.group ? <NavGroup label={child.group} className="ml-4" /> : null}
                  <NavLink path={child.path} label={child.label} current={pathname === child.path} indent onNavigate={onNavigate} />
                </Fragment>
              ))
            : null}
        </div>
      ))}
    </nav>
  );
}

/** The second level of a shell's menu as its own column beside the page (tablet width up). */
function SubNav({ entry, pathname }: { entry: NavEntry; pathname: string }) {
  return (
    <nav aria-label={entry.label} className="hidden min-w-0 flex-col gap-0.5 border-r border-line p-2 tablet:flex">
      {(entry.children ?? []).map((child, i, all) => (
        <Fragment key={child.id}>
          {child.group !== undefined && child.group !== all[i - 1]?.group ? <NavGroup label={child.group} first={i === 0} /> : null}
          <NavLink path={child.path} label={child.label} current={pathname === child.path} />
        </Fragment>
      ))}
    </nav>
  );
}

/** On any public screen but the start page, the way back to it. */
function WayBack({ pathname, onNavigate }: { pathname: string; onNavigate: () => void }) {
  if (pathname === "/") return null;
  return (
    <div className="px-2 pt-2">
      <NavLink path="/" label="Start page" current={false} onNavigate={onNavigate} />
    </div>
  );
}

/**
 * The outer frame shared by the Public, Studio and Admin shells: the public site has one button in its corner, Studio and
 * Admin a side menu (a drawer on a phone); then the page, and the empty slots where the persistent controllers will mount.
 * One component serves all three shells, so moving between shells does not recreate the slots (a live broadcast
 * must survive that). The slots are not inside the changing page.
 */
export function ShellFrame({ shell, pathname, children }: { shell: ShellId; pathname: string; children: ReactNode }) {
  const station = useStation();
  const stationName = station.name;
  const [menuOpen, setMenuOpen] = useState(false);
  useFocusAfterRemoval();
  useFocusInSight();
  const access = useShellAccess(shell, pathname, MANAGER_PAGES.includes(pathname.replace(/\/$/, "")));
  // Someone who may not open this shell gets the Public menus, so there is somewhere to go.
  const view = access === "signed-out" || access === "refused" ? "public" : shell;
  const section = NAVIGATION[view].find((entry) => entry.children !== undefined && isInside(pathname, entry));
  const ownSettings = <ModuleSlot id="account.settings" />;
  const drawer = (
    <Drawer trigger={<IconButton label="Open menu" icon="menu" variant="quiet" />} title={stationName} closeLabel="Close menu" open={menuOpen} onOpenChange={setMenuOpen}>
      {/* The public site is one page with no menu, so its drawer holds the account, and the way back from any other screen. */}
      {view !== "public" ? (
        <ShellNav shell={view} pathname={pathname} children onNavigate={() => setMenuOpen(false)} />
      ) : (
        <WayBack pathname={pathname} onNavigate={() => setMenuOpen(false)} />
      )}
      <div className={view === "public" ? "p-3" : "border-t border-line p-3"}>
        <AccountMenu settingsExtra={ownSettings} onNavigate={(path) => { setMenuOpen(false); navigate(path); }} compact={view === "public"} current={view} />
      </div>
    </Drawer>
  );
  const signIn = () => navigate(`/sign-in?next=${encodeURIComponent(pathname)}`);
  return (
    <div data-shell={view} className="flex min-h-dvh min-w-0 flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-10 focus:rounded-control focus:border focus:border-line-strong focus:bg-surface focus:px-4 focus:py-3 focus:font-semibold"
      >
        Skip to content
      </a>
      <UnsavedPrompt />
      {shell === "public" ? null : <SessionEnded onSignIn={signIn} />}
      <Slot id="studio.session" className="contents">
        <OnAirBar showReturn={pathname !== "/studio"} onReturn={() => navigate("/studio")} />
      </Slot>
      <div className="flex min-w-0 flex-1">
        {view === "public" ? null : (
          <aside className="sticky top-under-onair hidden h-under-onair w-55 shrink-0 flex-col overflow-y-auto border-r border-line bg-side tablet:flex">
            <div data-testid="brand-row" className="flex min-h-bar shrink-0 items-center gap-2 px-4 py-2">
              <StationBrand station={station} />
            </div>
            <div className="flex-1">
              <ShellNav shell={view} pathname={pathname} />
            </div>
            <Slot id="shell.account" className="border-t border-line p-2">
              <AccountMenu settingsExtra={ownSettings} onNavigate={navigate} current={view} />
            </Slot>
          </aside>
        )}
        <div className="relative flex min-w-0 flex-1 flex-col">
          {view === "public" ? (
            <PublicCorner menuButton={drawer} />
          ) : (
            <header className="flex min-w-0 items-center gap-3 border-b border-line bg-side px-2 py-1 tablet:hidden">
              {drawer}
              <StationBrand station={station} />
            </header>
          )}
          <main id="main" tabIndex={-1} className={cx("flex min-w-0 flex-1 flex-col outline-none", section !== undefined && "layout-settings")}>
            {section === undefined ? null : <SubNav entry={section} pathname={pathname} />}
            {access === "open" ? children : <NoAccess access={access} onSignIn={signIn} />}
          </main>
          <SaveDock />
          {view === "public" ? (
            <div className="sticky bottom-0 z-3">
              <ConsentQuestion />
              <Slot id="player.bar">
                <PlayerBar onNavigate={navigate} />
              </Slot>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
