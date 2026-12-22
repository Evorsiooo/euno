import { Button as BaseButton } from "@base-ui/react/button";
import type { ComponentProps, ReactNode } from "react";
import { cx } from "./cx";
import { Icon, type IconName } from "./icons";

export type ButtonVariant = "primary" | "strong" | "secondary" | "quiet" | "danger" | "end";
export type ButtonSize = "regular" | "primary";

const BASE =
  "inline-flex max-w-full min-w-touch items-center justify-center gap-2 rounded-control py-1 text-center text-body font-semibold break-anywhere select-none motion-press data-disabled:opacity-50 data-disabled:cursor-not-allowed";

const TEXT_PADDING = "px-3.5";

const VARIANT: Record<ButtonVariant, string> = {
  primary: "bg-accent text-accent-fg hover:bg-accent-hover",
  strong: "bg-ink text-ink-fg hover:opacity-90",
  secondary: "border border-edge bg-control text-fg hover:bg-control-hover",
  quiet: "bg-transparent text-fg-muted hover:bg-control-hover hover:text-fg",
  danger: "bg-error text-error-fg hover:opacity-90",
  // Stops something that is running, such as a broadcast: red words, without the weight of a red fill.
  end: "border border-edge bg-control text-error hover:bg-control-hover",
};

const SIZE: Record<ButtonSize, string> = {
  regular: "min-h-touch",
  primary: "min-h-touch-primary",
};

export type ButtonProps = Omit<ComponentProps<typeof BaseButton>, "className"> & {
  variant?: ButtonVariant;
  /** "primary" is the 48 px size for the one main action of a region (play, go live, end broadcast). */
  size?: ButtonSize;
  className?: string;
};

/** Text button. Labels are verb-first, one to three words, sentence case (design guide section 4). */
export function Button({ variant = "secondary", size = "regular", className, ...rest }: ButtonProps) {
  return <BaseButton className={cx(BASE, TEXT_PADDING, VARIANT[variant], SIZE[size], className)} {...rest} />;
}

export type IconButtonProps = Omit<ButtonProps, "children" | "aria-label"> & {
  /** Required: an icon alone has no name for a screen reader. */
  label: string;
  icon: IconName;
  children?: ReactNode;
};

/** Icon-only button with a required accessible name. */
export function IconButton({ label, icon, variant = "quiet", size = "regular", className, ...rest }: IconButtonProps) {
  return (
    <BaseButton
      aria-label={label}
      className={cx(BASE, VARIANT[variant], SIZE[size], size === "primary" ? "w-touch-primary" : "w-touch", className)}
      {...rest}
    >
      <Icon name={icon} />
    </BaseButton>
  );
}
