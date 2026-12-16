import { EmbedFrame } from "../features/embed-player/ui/embed-frame";

/**
 * The frame another website puts in an `<iframe>`: one row with the now-playing player. It has no menu and no page
 * title, and it works from 320 px wide. The Play control of the player engine mounts in the `embed.player` slot inside it.
 */
export function EmbedShell() {
  return (
    <div className="flex min-h-dvh min-w-0 items-center bg-canvas p-3">
      <div className="min-w-0 flex-1">
        <EmbedFrame />
      </div>
    </div>
  );
}
