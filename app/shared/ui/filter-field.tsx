import { useId, type ComponentProps } from "react";

/* The filters of a table page, in the page bar: each label sits beside its field so the row stays one line tall. */

export function FilterField({ label, error, ...input }: Omit<ComponentProps<"input">, "className"> & { label: string; error?: string }) {
  const id = useId();
  const errorId = `${id}-error`;
  return (
    <>
      <div className="flex w-full min-w-0 items-center gap-2 tablet:w-auto">
        <label htmlFor={id} className="w-14 shrink-0 text-label font-semibold break-anywhere text-fg-muted tablet:w-auto">
          {label}
        </label>
        <input
          id={id}
          className="min-h-touch w-full min-w-0 flex-1 field-box rounded-control border border-edge bg-surface px-2.5 text-body text-fg aria-invalid:border-error tablet:w-40 tablet:flex-none"
          {...(error === undefined ? {} : { "aria-invalid": true, "aria-describedby": errorId })}
          {...input}
        />
      </div>
      {/* A line of its own after the fields: beside one it would squeeze the date unreadable. */}
      {error === undefined ? null : (
        <p id={errorId} role="alert" className="order-last min-w-0 basis-full text-caption font-semibold break-anywhere text-error">
          {error}
        </p>
      )}
    </>
  );
}
