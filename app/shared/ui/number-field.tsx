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
};

/** A number box that shows its range and checks it when the box is left (ux-spec 6). */
export function NumberField({ value, range, whole = true, checked = false, hint, onBlur, ...control }: Props) {
  const [left, setLeft] = useState(false);
  const error = range !== undefined && (left || checked) ? numberProblem(value, range, whole) : undefined;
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
    />
  );
}
