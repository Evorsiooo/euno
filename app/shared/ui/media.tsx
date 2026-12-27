import type { ReactNode } from "react";
import { cx } from "./cx";
import { Icon } from "./icons";

/* Music and people are shown with a picture: cover art, or a plain tile with a note or an initial. */

export function Cover({ url, size = "row", paused = false }: { url: string | null; size?: "row" | "bar" | "large" | "hero"; paused?: boolean }) {
  const box = cx("shrink-0 rounded-control bg-surface-muted object-cover", size === "hero" ? "size-24" : size === "large" ? "size-14" : size === "bar" ? "size-12" : "size-9");
  if (url !== null && !paused) return <img src={url} alt="" loading="lazy" className={box} />;
  return (
    <span aria-hidden="true" className={cx(box, "flex items-center justify-center text-fg-muted")}>
      <Icon name={paused ? "pause" : "music"} />
    </span>
  );
}

type SongTextProps = { title: string; artist: string; meta?: string; row?: boolean };

/**
 * One song in a list: picture, title and artist, a line under them, and its buttons. In a `row` (a list the DJ reorders)
 * the title is one line and the artist sits with what is under it, so each song stays two lines high.
 */
export function SongText({ title, artist, meta, row = false }: SongTextProps) {
  const full = artist === "" ? title : `${title} · ${artist}`;
  if (row) {
    const under = [artist, meta].filter(Boolean).join(" · ");
    return (
      <span className="flex min-w-0 flex-1 basis-28 flex-col" title={full}>
        <span className="line-clamp-1 min-w-0 font-medium break-anywhere @max-cramped:line-clamp-none">{title}</span>
        {under === "" ? null : <span className="line-clamp-1 min-w-0 text-caption break-anywhere text-fg-muted tabular-nums @max-cramped:line-clamp-none">{under}</span>}
      </span>
    );
  }
  return (
    <span className="flex min-w-0 flex-1 basis-24 flex-col">
      <span className="line-clamp-2 min-w-0 break-anywhere @max-cramped:line-clamp-none" title={full}>
        <span className="font-medium">{title}</span>
        {artist === "" ? null : <span className="text-fg-muted"> · {artist}</span>}
      </span>
      {meta === undefined ? null : <span className="text-caption text-fg-muted tabular-nums">{meta}</span>}
    </span>
  );
}

/** The one boxed thing on a screen: what is on air, or who is. */
export function Box({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx("flex min-w-0 items-center gap-3 rounded-surface border border-line bg-surface p-3", className)}>{children}</div>;
}

/** A person as a round initial, ringed while they talk. In a table row it is small, outlined and two letters. */
export function Avatar({ name, talking = false, small = false, pictureUrl }: { name: string; talking?: boolean; small?: boolean; pictureUrl?: string | undefined }) {
  return (
    <span aria-hidden="true" className={cx("flex shrink-0 items-center justify-center rounded-pill bg-surface-muted font-semibold uppercase", small ? "size-8 border border-line text-caption text-fg-muted" : "size-10", talking && "ring-2 ring-synced ring-offset-2 ring-offset-surface")}>
      {pictureUrl === undefined ? name.slice(0, small ? 2 : 1) : <img src={pictureUrl} alt="" className="size-full rounded-pill object-cover" />}
    </span>
  );
}

const BARS = [3, 4, 5, 6, 7, 8] as const;
const HEIGHT: Record<(typeof BARS)[number], string> = { 3: "h-1.5", 4: "h-2", 5: "h-2.5", 6: "h-3", 7: "h-3.5", 8: "h-4" };

/** A small live level, 0 to 100, for the eye only: what the microphone is doing is also said in words beside it. */
export function LevelBars({ level }: { level: number }) {
  return (
    <span aria-hidden="true" className="flex h-4 shrink-0 items-end gap-0.5">
      {BARS.map((bar, index) => (
        <i key={bar} className={cx("w-1 rounded-control", HEIGHT[bar], level > (index * 100) / BARS.length ? "bg-ink" : "bg-line")} />
      ))}
    </span>
  );
}
