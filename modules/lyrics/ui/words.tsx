import { useEffect, useRef, useState } from "react";
import { timedFetch } from "../../../app/entities/session/timedFetch";
import type { ModuleSlotProps } from "../../clientTypes";
import { lineAt, type LyricLine } from "../parse";
import { linesOf } from "./lines";

/** How often the current line is checked. Only a change of line redraws. */
const FOLLOW_MS = 250;

/** The line being sung, or -1. Null when this page is not following the song. */
function useCurrentLine(lines: readonly LyricLine[], positionMs: (() => number | null) | undefined): number | null {
  const [line, setLine] = useState<number | null>(null);
  const position = useRef(positionMs);
  position.current = positionMs;
  const follows = positionMs !== undefined && lines.some((each) => each.atMs !== null);
  useEffect(() => {
    if (!follows) return;
    const look = () => {
      const at = position.current?.() ?? null;
      setLine(at === null ? null : lineAt(lines, at));
    };
    look();
    const timer = window.setInterval(look, FOLLOW_MS);
    return () => window.clearInterval(timer);
  }, [lines, follows]);
  return follows ? line : null;
}

function Words({ lines, positionMs }: { lines: readonly LyricLine[]; positionMs: ModuleSlotProps["positionMs"] }) {
  const current = useCurrentLine(lines, positionMs);
  const box = useRef<HTMLOListElement>(null);
  // Only the box scrolls, never the dialog around it.
  useEffect(() => {
    const list = box.current;
    const row = current === null ? undefined : (list?.children[current] as HTMLElement | undefined);
    if (list === null || row === undefined) return;
    list.scrollTop = row.offsetTop - (list.clientHeight - row.offsetHeight) / 2;
  }, [current]);
  return (
    <ol ref={box} tabIndex={0} aria-label="Words of this song" className="relative max-h-64 min-w-0 overflow-y-auto">
      {lines.map((line, index) => (
        <li key={index} aria-current={index === current ? "true" : undefined} className={`min-h-6 py-1 break-anywhere ${current === null || index === current ? "text-fg" : "text-fg-muted"} ${index === current ? "font-semibold" : ""}`}>
          {line.text}
        </li>
      ))}
    </ol>
  );
}

function ForTrack({ trackId, positionMs }: { trackId: string; positionMs: ModuleSlotProps["positionMs"] }) {
  const [lines, setLines] = useState<readonly LyricLine[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    timedFetch(`/api/modules/lyrics/words?trackId=${encodeURIComponent(trackId)}`, { signal: controller.signal })
      .then(async (response) => setLines(linesOf(response.ok ? await response.json() : null) ?? []))
      // Words that do not arrive are simply not shown.
      .catch(() => undefined);
    return () => controller.abort();
  }, [trackId]);
  return lines.length === 0 ? <span data-module-empty hidden /> : <Words lines={lines} positionMs={positionMs} />;
}

/** The words of the song playing, in the Now playing dialog at full quality. Nothing shows for a song without any. */
export function Lyrics({ trackId, positionMs, fullQuality }: ModuleSlotProps) {
  return typeof trackId === "string" && fullQuality !== false ? <ForTrack key={trackId} trackId={trackId} positionMs={positionMs} /> : <span data-module-empty hidden />;
}
