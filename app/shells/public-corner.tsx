/** The public site has no header or menu bar: one button in the corner opens the account (sign in, the panel, settings, sign out). */
import type { ReactNode } from "react";

export function PublicCorner({ menuButton }: { readonly menuButton: ReactNode }) {
  return <div className="public-corner absolute top-3 right-3 z-3 rounded-control bg-surface text-fg shadow-raised">{menuButton}</div>;
}
