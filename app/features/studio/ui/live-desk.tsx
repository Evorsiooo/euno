import type { ReactNode } from "react";
import { useStudioDesk } from "../model/show";
import { useQueue } from "../model/useQueue";
import { AddPanel } from "./add-panel";
import { CohostList } from "./cohost-panel";
import { Decks, DeskLibrary } from "./desk/decks";
import { PadsSection } from "./pads-section";
import { QueueSection } from "./queue-section";
import "./live.css";

/**
 * A live show under the page bar, in either way of running it. What is in both ways (who else is on, the pads, what
 * modules add) keeps its place in the page, so switching starts none of it over; live.css places the parts.
 */
export function LiveDesk({ curator, onAir, panels }: { curator: boolean; onAir: ReactNode; panels: ReactNode }) {
  const queue = useQueue();
  const { on } = useStudioDesk();
  const add = (trackId: string, position: "next" | "end") => queue.change({ type: "autodj.queue", payload: { trackId, position } });
  return (
    <div data-workspace {...(on ? { "data-desk": true } : {})} className="live-grid">
      <div className="live-main">{on ? <Decks /> : <QueueSection state={queue} />}</div>
      <div className="live-pads">
        <PadsSection curator={curator} />
      </div>
      <div className="live-add">{on ? <DeskLibrary /> : <AddPanel onAdd={add} />}</div>
      {/* After the music for the keyboard, as they stand beside it; a narrow screen shows them first (live.css). */}
      <div className="live-calls">
        <CohostList />
        <div className="live-added">{onAir}</div>
      </div>
      <div className="live-panels">
        <div className="live-added">{panels}</div>
      </div>
    </div>
  );
}
