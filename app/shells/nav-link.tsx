import type { MouseEvent } from "react";
import { navigate } from "../navigation/location";
import { NavItem } from "../shared/ui/nav-item";

/** A menu entry that changes screen without reloading, but still opens in a new tab on Ctrl, Cmd or middle click. */
export function NavLink({ path, label, current, indent = false, onNavigate }: { path: string; label: string; current: boolean; indent?: boolean; onNavigate?: () => void }) {
  const go = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(path);
    onNavigate?.();
  };
  return (
    <NavItem href={path} current={current} onClick={go} className={indent ? "ml-4" : undefined}>
      <span className="min-w-0 break-anywhere">{label}</span>
    </NavItem>
  );
}
