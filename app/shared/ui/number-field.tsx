import { useState } from "react";
import { TextField, type TextFieldProps } from "./field";

export type Range = { readonly min?: number; readonly max?: number };

export const rangeHint = ({ min, max }: Range): string => (min !== undefined && max !== undefined ? `From ${min} to ${max}.` : min !== undefined ? `At least ${min}.` : "");

function wording({ min, max }: Range, whole: boolean): string {
  if (min !== undefined && max !== undefined) return `Enter a number from ${min} to ${max}.`;
  if (min !== undefined) return `Enter a number of at least ${min}.`;
  return whole ? "Enter a whole number." : "Enter a number.";
}

/** What is wrong with the text as a number in the range, or undefined. */
export function numberProblem(text: string, range: Range, whole: boolean): string | undefined {
  const value = text.trim() === "" ? Number.NaN : Number(text);
  const number = Number.isFinite(value) && (!whole || Number.isInteger(value));
  const inside = value >= (range.min ?? -Infinity) && value <= (range.max ?? Infinity);
  return number && inside ? undefined : wording(range, whole);
}

type Props = Omit<TextFieldProps, "value" | "error"> & {
  value: string;
  /** The allowed range. Undefined while it is not known yet: nothing is checked then, and the server still refuses. */
  range: Range | undefined;
  whole?: boolean;
  /** Show the problem even if the box was never left, such as after a press of Save. */
  checked?: boolean;
  /** An empty box is allowed (it means "none"). */
  optional?: boolean;
  /** A problem the form found itself, such as two boxes that disagree. It is shown first. */
  problem?: string | undefined;
};

/** What to show under the box: the form's own problem first, else the box's once it has been left. */
function errorOf({ value, range, whole, shown, optional }: { value: string; range: Range | undefined; whole: boolean; shown: boolean; optional: boolean }): string | undefined {
  if (range === undefined || !shown || (optional && value.trim() === "")) return undefined;
  return numberProblem(value, range, whole);
}

/** A number box that shows its range and checks it when the box is left (ux-spec 6). */
export function NumberField({ value, range, whole = true, checked = false, optional = false, problem, hint, onBlur, onKeyDown, ...control }: Props) {
  const [left, setLeft] = useState(false);
  const error = problem ?? errorOf({ value, range, whole, shown: left || checked, optional });
  const said = [hint, range === undefined ? "" : rangeHint(range)].filter((part) => part !== undefined && part !== "").join(" ");
  return (
    <TextField
      inputMode={whole ? "numeric" : "decimal"}
      {...control}
      value={value}
      {...(said === "" ? {} : { hint: said })}
      {...(error === undefined ? {} : { error })}
      onBlur={(event) => {
        setLeft(true);
        onBlur?.(event);
      }}
      onKeyDown={(event) => {
        // Enter sends the form without leaving the box, so the range is named then too.
        if (event.key === "Enter") setLeft(true);
        onKeyDown?.(event);
      }}
    />
  );
}
