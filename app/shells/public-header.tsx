/** The top of every public page: the station, its few pages, and the account. No side menu: this is the station's own site. */
import type { MouseEvent, ReactNode } from "react";
import type { NavEntry } from "../navigation/registry";
import { navigate } from "../navigation/location";
import { cx } from "../shared/ui/cx";

function Tab({ path, label, current }: { path: string; label: string; current: boolean }) {
  const go = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(path);
  };
  return (
    <a
      href={path}
      onClick={go}
      aria-current={current ? "page" : undefined}
      className={cx(
        "flex min-h-touch min-w-0 items-center border-b-4 px-3 pt-1 tablet:min-h-bar-row font-display text-title break-anywhere",
        current ? "border-accent font-bold text-fg" : "border-transparent font-semibold text-fg-muted hover:text-fg",
      )}
    >
      {label}
    </a>
  );
}

type Props = {
  readonly brand: ReactNode;
  readonly menu: readonly NavEntry[];
  readonly pathname: string;
  /** The phone's menu button, with its drawer. */
  readonly menuButton: ReactNode;
  readonly account: ReactNode;
};

export function PublicHeader({ brand, menu, pathname, menuButton, account }: Props) {
  return (
    <header className="z-2 min-w-0 border-b border-line bg-side tablet:sticky tablet:top-under-onair">
      <div className="mx-auto flex max-w-270 min-w-0 flex-wrap items-center gap-x-3 px-2 tablet:gap-x-8 tablet:px-8">
        <div data-testid="brand-row" className="flex min-w-0 flex-1 items-center gap-2 px-2 py-2 tablet:max-w-64 tablet:flex-none tablet:px-0">
          {brand}
        </div>
        {/* Below desktop width the account is in the menu, so a signed-in row never wraps the header. */}
        <div className="ml-auto tablet:order-last wide:hidden">{menuButton}</div>
        <nav aria-label="Main" className="order-last flex min-w-0 basis-full flex-wrap items-center tablet:order-none tablet:flex-none tablet:basis-auto">
          {menu.map((entry) => (
            <Tab key={entry.id} path={entry.path} label={entry.label} current={pathname === entry.path || pathname.startsWith(`${entry.path}/`)} />
          ))}
        </nav>
        <div className="ml-auto hidden min-w-0 wide:block">{account}</div>
      </div>
    </header>
  );
}
