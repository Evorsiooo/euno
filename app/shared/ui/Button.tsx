import type { ButtonHTMLAttributes } from "react";

export type ButtonVariant = "primary" | "secondary";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  readonly variant?: ButtonVariant;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary: "bg-accent-primary text-accent-contrast",
  secondary: "bg-surface-subtle text-ink-primary border border-border-subtle",
};

/**
 * Accessible native button primitive enforcing comfortable 44px touch targets
 * and compositor-only hover/press feedback.
 */
export function Button({
  variant = "primary",
  type = "button",
  className = "",
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`euno-compositor-fade euno-pressable inline-flex min-h-11 min-w-11 items-center justify-center rounded-md px-4 py-2 text-sm font-medium whitespace-nowrap disabled:opacity-50 ${VARIANT_CLASSES[variant]} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}
