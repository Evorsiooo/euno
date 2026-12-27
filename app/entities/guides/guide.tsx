import { createContext, useContext, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Button } from "../../shared/ui/button";
import { cx } from "../../shared/ui/cx";
import { Fold } from "../../shared/ui/fold";
import { Markdown } from "../markdown/markdown";
import { guideText } from "./sections";

const GuideOpen = createContext(false);

/** One piece of the setup guide: a section of docs/setup.md, or only one numbered or named part of it. "" is its opening lines. */
export type GuidePiece = { readonly title: string; readonly part?: string };

/** Whether the page's guide is on. Something folded away that has a piece of the guide opens itself then. */
export const useGuideOpen = () => useContext(GuideOpen);

function Text({ title, part }: GuidePiece) {
  return <Markdown text={guideText(title, window.location.origin, part)} />;
}

/**
 * A page or panel with a guide: one button that turns the guide on. The guide is not a column of its own: each piece of
 * it stands beside the setting it explains (`Explained`), so it is read while filling in.
 */
export function Guided({ children, offered = true }: { children: ReactNode; /** False while there is nothing on the page the guide is about. */ offered?: boolean }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || !open) return;
    event.stopPropagation();
    setOpen(false);
    button.current?.focus();
  };
  return (
    <GuideOpen.Provider value={open}>
      <div className={cx("flex min-w-0 flex-col gap-3", open && "guide-open")} onKeyDown={onKeyDown}>
        {offered ? (
          <Button ref={button} variant="secondary" className="self-start" aria-expanded={open} onClick={() => setOpen((now) => !now)}>
            {open ? "Close the guide" : "How to set this up"}
          </Button>
        ) : null}
        {children}
      </div>
    </GuideOpen.Provider>
  );
}

/**
 * Some settings and the pieces of the guide about them: beside them on a wide screen, right after them on a narrow one.
 * Outside an open guide it is the settings alone. `also` is folded under its title, for help with no setting of its own.
 */
export function Explained({ name, pieces, also = [], children }: { name: string; pieces: readonly GuidePiece[]; also?: readonly string[]; children: ReactNode }) {
  const open = useContext(GuideOpen);
  // The settings stay in the same place in the tree, so opening the guide never clears what was typed.
  return (
    <div className={cx("explained-block min-w-0", open ? "explained" : "flex flex-col")}>
      <div className="min-w-0">{children}</div>
      {open ? (
        <div role="note" aria-label={`Guide: ${name}`} className="guide-note flex min-w-0 flex-col gap-3">
          {pieces.map((piece) => (
            <Text key={`${piece.title} ${piece.part ?? ""}`} {...piece} />
          ))}
          {also.map((title) => (
            <Fold key={title} title={title} onToggle={() => undefined}>
              <Text title={title} />
            </Fold>
          ))}
        </div>
      ) : null}
    </div>
  );
}
