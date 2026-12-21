import type { ReactNode } from "react";

/**
 * Small decorative icons. They are hidden from screen readers: the words next to them carry
 * the meaning (a signal never relies on colour or shape alone).
 */
export type IconName = "on-air" | "synced" | "warn" | "error" | "info" | "close" | "check" | "menu" | "play" | "pause" | "previous" | "next";

const PATHS: Record<IconName, ReactNode> = {
  "on-air": <circle cx="12" cy="12" r="6" fill="currentColor" />,
  synced: <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />,
  warn: <path d="M12 3.5l9.5 16.5h-19L12 3.5zM12 10v4.5M12 17v.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />,
  error: <path d="M7 7l10 10M17 7L7 17" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />,
  info: <path d="M12 11v6M12 7.5v.5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />,
  menu: <path d="M4 7h16M4 12h16M4 17h16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />,
  close: <path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />,
  previous: <path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />,
  next: <path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />,
  play: <path d="M8 5.5v13l11-6.5-11-6.5z" fill="currentColor" />,
  pause: <path d="M8 5.5v13M16 5.5v13" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" />,
};

export function Icon({ name, className }: { name: IconName; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" className={className ?? "size-5 shrink-0"}>
      {PATHS[name]}
    </svg>
  );
}
