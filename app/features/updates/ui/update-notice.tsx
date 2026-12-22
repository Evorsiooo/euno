import type { MouseEvent } from "react";
import { Notice } from "../../../shared/ui/notice";
import { useUpdates } from "../model/useUpdates";

const PAGE = "/admin/settings/updates";

/** The Overview's "Update available" line. It shows nothing unless a newer release exists (a failed check is silent). */
export function UpdateNotice({ onNavigate }: { onNavigate: (path: string) => void }) {
  const load = useUpdates();
  if (load.status !== "ready" || load.value.update === null) return null;
  const open = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onNavigate(PAGE);
  };
  return (
    <Notice tone="info" title="Update available">
      Version {load.value.update.version} is out.{" "}
      <a href={PAGE} onClick={open} className="underline underline-offset-4">
        See what changed
      </a>
    </Notice>
  );
}
