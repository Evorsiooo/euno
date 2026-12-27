import { useId, type ReactNode } from "react";
import { Icon } from "./icons";

/**
 * One ready-made choice as a card: an outline and a tick mark the chosen one. A `radio` card is one of a set; a
 * `checkbox` card can be ticked with others. The whole card is the target; `extra` (a link, buttons) sits under it.
 */
export function ChoiceCard({ type = "radio", name, title, about, checked, onChange, lead, badge, extra }: { type?: "radio" | "checkbox"; name: string; title: string; about?: ReactNode; checked: boolean; onChange: (checked: boolean) => void; /** A small picture of the choice, above its name. */ lead?: ReactNode; badge?: ReactNode; extra?: ReactNode }) {
  const titleId = useId();
  const aboutId = useId();
  return (
    <div className="choice-card flex min-w-0 flex-col rounded-surface border border-line bg-surface">
      <div className="relative flex min-h-touch min-w-0 flex-1 flex-col gap-2 p-3">
        <input type={type} name={name} checked={checked} onChange={(event) => onChange(event.target.checked)} aria-labelledby={titleId} {...(about === undefined ? {} : { "aria-describedby": aboutId })} className="absolute inset-0 cursor-pointer appearance-none rounded-surface" />
        {lead}
        <span className="flex min-w-0 items-start gap-2">
          <span aria-hidden="true" className={`choice-mark flex size-5 shrink-0 items-center justify-center border border-line-strong ${type === "radio" ? "rounded-pill" : "rounded-control"}`}>
            <Icon name="check" className="size-4" />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span id={titleId} className="font-semibold break-anywhere text-fg">
              {title}
            </span>
            {about === undefined ? null : (
              <span id={aboutId} className="text-caption break-anywhere text-fg-muted">
                {about}
              </span>
            )}
          </span>
        </span>
        {badge}
      </div>
      {extra === undefined ? null : <div className="flex min-w-0 flex-col gap-2 px-3 pb-3 text-caption">{extra}</div>}
    </div>
  );
}
