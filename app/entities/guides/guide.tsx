import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Button, IconButton } from "../../shared/ui/button";
import { Fold } from "../../shared/ui/fold";
import { Markdown } from "../markdown/markdown";
import { guideText } from "./sections";

function Text({ title }: { title: string }) {
  return <Markdown text={guideText(title, window.location.origin)} />;
}

/** One section as it is; several each folded under its title. */
function Body({ titles }: { titles: readonly string[] }) {
  const [only] = titles;
  if (titles.length === 1) return <Text title={only!} />;
  return (
    <div className="flex min-w-0 flex-col">
      {titles.map((title) => (
        <Fold key={title} title={title} onToggle={() => undefined}>
          <Text title={title} />
        </Fold>
      ))}
    </div>
  );
}

/**
 * The "How to set this up" button and the panel it opens. It never moves or hides what it explains: beside the page it
 * fills its own column, and `panel` says where it goes on a narrower window.
 */
function Help({ titles, panel }: { titles: readonly string[]; panel: "guide-panel" | "guide-inset" }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  // The panel goes away with the focus in it, so focus goes back to what opened it.
  const close = () => {
    setOpen(false);
    button.current?.focus();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || !open) return;
    event.stopPropagation();
    close();
  };
  return (
    <div className="flex min-h-0 min-w-0 flex-col gap-3" onKeyDown={onKeyDown}>
      <Button ref={button} variant="secondary" className="self-start" aria-expanded={open} aria-controls={id} onClick={() => setOpen((now) => !now)}>
        {open ? "Close the guide" : "How to set this up"}
      </Button>
      <section id={id} aria-label="Guide" hidden={!open} className={`${panel} min-w-0 flex-col bg-surface`}>
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line py-1 pr-1 pl-3">
          <strong className="min-w-0 break-anywhere">{titles.length === 1 ? titles[0] : "Guides"}</strong>
          <IconButton label="Close guide" icon="close" variant="quiet" onClick={close} />
        </div>
        {/* A keyboard must be able to scroll a long guide that holds no links. */}
        <div tabIndex={0} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">
          {open ? <Body titles={titles} /> : null}
        </div>
      </section>
    </div>
  );
}

/**
 * A page with a guide: the page, and from desktop width a column on its right kept for the guide whether it is open or
 * not, so that opening it moves nothing. Narrower, the guide is a sheet at the foot of the window and the page gains
 * room below, so every field can be scrolled above it (`.guided` in index.css).
 */
export function Guided({ titles, children }: { titles: readonly string[]; children: ReactNode }) {
  return (
    <div className="guided flex min-w-0 flex-col gap-3 desktop:flex-row desktop:items-start desktop:gap-6">
      <div className="min-w-0 desktop:sticky desktop:top-below-bar desktop:order-2 desktop:w-80 desktop:shrink-0">
        <Help titles={titles} panel="guide-panel" />
      </div>
      <div className="min-w-0 desktop:order-1 desktop:flex-1">{children}</div>
    </div>
  );
}

/** The same guide inside a side panel, which gives it its own room. */
export function SheetGuide({ titles }: { titles: readonly string[] }) {
  return <Help titles={titles} panel="guide-inset" />;
}
