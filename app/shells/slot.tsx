import type { ReactNode } from "react";
import { FRAME_SLOTS, type FrameSlotId } from "../navigation/registry";

/**
 * An empty mount point. It renders one empty element with no size, so nothing shows and nothing moves.
 * The persistent controllers (Phase 4) will mount here. The element sits outside the part of the page
 * that changes between screens, so it is not recreated when the person navigates.
 * `FRAME_SLOTS` lists the closed set of slot names.
 */
export function Slot({ id, children, className }: { id: FrameSlotId; children?: ReactNode; className?: string }) {
  return (
    <div data-slot={id} data-slot-shell={FRAME_SLOTS[id].shell} className={className}>
      {children}
    </div>
  );
}
