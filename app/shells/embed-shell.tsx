import { Slot } from "./slot";

/**
 * The frame another website puts in an `<iframe>`: one row with the slot for the embedded player. Nothing else is
 * in it; the player widget that fills the slot is built in Phase 4 step 3. It has no menu and no page title, and
 * it works from 320 px wide.
 */
export function EmbedShell() {
  return (
    <div className="flex min-h-dvh min-w-0 items-center bg-canvas p-3">
      <div className="min-w-0 flex-1">
        <Slot id="embed.player" />
      </div>
    </div>
  );
}
