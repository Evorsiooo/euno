import { useId, type ComponentProps } from "react";
import { cx } from "./cx";

export type SelectOption = { readonly value: string; readonly label: string };

export type SelectFieldProps = Omit<ComponentProps<"select">, "className" | "children"> & {
  /** Visible label, always shown outside the field. */
  label: string;
  options: readonly SelectOption[];
  hint?: string;
  className?: string;
};

/**
 * Labelled choice from a short fixed list. It is the browser's own select, so the list works on every phone and with every
 * screen reader; use Tabs for a filter and a radio group is not needed for three or four choices.
 */
export function SelectField({ label, options, hint, className, ...rest }: SelectFieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  return (
    <div className={cx("flex min-w-0 flex-col gap-1", className)}>
      <label htmlFor={id} className="text-label font-semibold break-anywhere text-fg">
        {label}
      </label>
      <select
        id={id}
        aria-describedby={hint === undefined ? undefined : hintId}
        className="min-h-touch w-full min-w-0 field-box rounded-control border border-edge bg-surface px-2.5 text-title text-fg tablet:text-body disabled:opacity-50"
        {...rest}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {hint === undefined ? null : (
        <p id={hintId} className="text-caption break-anywhere text-fg-muted">
          {hint}
        </p>
      )}
    </div>
  );
}
