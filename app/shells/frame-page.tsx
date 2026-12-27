import type { ReactNode } from "react";
import { TopBar } from "../shared/ui/top-bar";
import { EmptyState } from "../shared/ui/states";
import { Button } from "../shared/ui/button";
import { navigate } from "../navigation/location";

/**
 * The content of an empty page frame: the top bar with the page's title and one plain message. The real
 * screens (docs/ux-spec.md) replace this in Phase 4; until then every page of every shell is this.
 */
export function FramePage({ title }: { title: string }) {
  return (
    <>
      <TopBar title={title} />
      <div className="min-w-0 p-4 tablet:p-6">
        <EmptyState title="Coming soon">This page is not available yet.</EmptyState>
      </div>
    </>
  );
}

/** A station's own page (CUSTOMIZING.md): the page bar with its title, and its content with the usual space around it. */
export function CustomFrame({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <TopBar title={title} />
      <div className="min-w-0 p-4 break-anywhere tablet:p-6">{children}</div>
    </>
  );
}

/** Shown for an address that is not a page. Generic on purpose: it never says why. */
export function NotFoundPage() {
  return (
    <>
      <TopBar title="Page not found" />
      <div className="min-w-0 p-4 tablet:p-6">
        <EmptyState title="Nothing is at this address" action={<Button onClick={() => navigate("/")}>Go to the start page</Button>} />
      </div>
    </>
  );
}
