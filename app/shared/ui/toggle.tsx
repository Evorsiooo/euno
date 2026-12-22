import { Checkbox as BaseCheckbox } from "@base-ui/react/checkbox";
import { Switch as BaseSwitch } from "@base-ui/react/switch";
import type { ComponentProps } from "react";
import { cx } from "./cx";
import { Icon } from "./icons";

type CheckboxRoot = ComponentProps<typeof BaseCheckbox.Root>;
type SwitchRoot = ComponentProps<typeof BaseSwitch.Root>;

const ROW = "flex min-w-0 min-h-touch cursor-pointer items-center gap-3 text-body text-fg";

/** Checkbox with a visible label. The whole row is the target (a full row). */
export function Checkbox({ label, className, ...rest }: Omit<CheckboxRoot, "className"> & { label: string; className?: string }) {
  return (
    <label className={cx(ROW, className)}>
      <BaseCheckbox.Root
        className="flex size-5 shrink-0 items-center justify-center rounded-control border border-line-strong bg-surface data-checked:border-ink data-checked:bg-ink data-checked:text-ink-fg data-indeterminate:border-ink data-indeterminate:bg-ink data-indeterminate:text-ink-fg data-disabled:opacity-50"
        {...rest}
      >
        <BaseCheckbox.Indicator>
          <Icon name={rest.indeterminate === true ? "minus" : "check"} className="size-4" />
        </BaseCheckbox.Indicator>
      </BaseCheckbox.Root>
      <span className="min-w-0 break-anywhere">{label}</span>
    </label>
  );
}

/** On/off switch with a visible label. The label stays the same; the state is announced by the switch. */
export function Switch({ label, className, ...rest }: Omit<SwitchRoot, "className"> & { label: string; className?: string }) {
  return (
    <label className={cx(ROW, className)}>
      <BaseSwitch.Root
        className="relative flex h-5 w-9 shrink-0 items-center rounded-pill border border-line-strong bg-surface-muted data-checked:border-ink data-checked:bg-ink data-disabled:opacity-50"
        {...rest}
      >
        <BaseSwitch.Thumb className="block size-3.5 translate-x-0.5 rounded-pill bg-fg motion-slide data-checked:translate-x-4.5 data-checked:bg-ink-fg" />
      </BaseSwitch.Root>
      <span className="min-w-0 break-anywhere">{label}</span>
    </label>
  );
}
