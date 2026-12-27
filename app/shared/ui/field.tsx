import { Field } from "@base-ui/react/field";
import type { ComponentProps } from "react";
import { cx } from "./cx";
import { Icon } from "./icons";

export type TextFieldProps = Omit<ComponentProps<typeof Field.Control>, "className" | "children"> & {
  /** Visible label, always shown outside the field (a placeholder is never a label). */
  label: string;
  /** Hide the label visually (it stays for screen readers). Only where the placeholder and the neighbouring words make the purpose obvious, e.g. a search box in a top bar. */
  hideLabel?: boolean;
  /** Short help shown under the field. */
  hint?: string;
  /** Error text, shown under the field. Specific about what was typed, generic about accounts and servers. */
  error?: string;
  className?: string;
  /** Lines shown, for text longer than one line. */
  lines?: number;
};

/**
 * Labelled text input. The label, hint and error are linked to the input for screen readers
 * by the headless Field. The error replaces nothing the person typed.
 */
export function TextField({ label, hideLabel = false, hint, error, className, lines, ...control }: TextFieldProps) {
  const invalid = error !== undefined && error !== "";
  const search = control.type === "search";
  return (
    <Field.Root invalid={invalid} className={cx("flex min-w-0 flex-col gap-1", className)}>
      <Field.Label className={hideLabel ? "sr-only" : "text-label font-semibold break-anywhere text-fg"}>{label}</Field.Label>
      <div className="relative flex min-w-0 items-center">
        {search ? <Icon name="search" className="pointer-events-none absolute left-2.5 size-4 text-fg-muted" /> : null}
        <Field.Control
          className={cx(
            "min-h-touch w-full min-w-0 field-box rounded-control border border-edge bg-surface text-body text-fg data-invalid:border-error data-disabled:opacity-50",
            search ? "pr-2.5 pl-8" : "px-2.5",
            lines === undefined ? undefined : "py-2",
          )}
          {...(lines === undefined ? {} : { render: <textarea rows={lines} /> })}
          {...control}
        />
      </div>
      {hint === undefined ? null : <Field.Description className="text-caption break-anywhere text-fg-muted">{hint}</Field.Description>}
      {/* Always on the page, so that an error added after leaving the box is announced. */}
      <div aria-live="polite" className="empty:-mt-1">
        {invalid ? <Field.Error match className="text-caption font-semibold break-anywhere text-error">{error}</Field.Error> : null}
      </div>
    </Field.Root>
  );
}
