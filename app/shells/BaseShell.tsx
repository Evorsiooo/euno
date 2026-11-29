import type { ReactNode } from "react";
import type { NavItem } from "../navigation/registry";

export interface BaseShellProps {
  readonly stationTitle: string;
  readonly navItems: readonly NavItem[];
  readonly activePath: string;
  readonly onSelectPath: (path: `/${string}`) => void;
  readonly children: ReactNode;
}

/**
 * Baseline responsive shell enforcing mobile-first layout, safe shrink
 * boundaries (`min-w-0`), dynamic viewport height (`100dvh`), and keyboard
 * skip navigation across all Phase 1 verification viewports.
 */
export function BaseShell({
  stationTitle,
  navItems,
  activePath,
  onSelectPath,
  children,
}: BaseShellProps) {
  return (
    <div className="euno-shell flex flex-col bg-surface-canvas text-ink-primary">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-accent-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-accent-contrast"
      >
        Skip to content
      </a>

      <header className="border-b border-border-subtle bg-surface-elevated">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h1
              data-testid="shell-brand"
              className="break-words text-lg font-bold leading-tight text-ink-primary"
            >
              {stationTitle}
            </h1>
          </div>

          <nav aria-label="Primary navigation" className="min-w-0">
            <ul className="flex flex-wrap gap-2">
              {navItems.map((item) => {
                const isActive = item.path === activePath;
                return (
                  <li key={item.id} className="min-w-0">
                    <button
                      type="button"
                      data-testid={`nav-item-${item.id}`}
                      aria-current={isActive ? "page" : undefined}
                      onClick={() => {
                        onSelectPath(item.path);
                      }}
                      className={`euno-compositor-fade min-h-11 max-w-full break-words rounded-md px-3 py-2 text-left text-sm font-medium ${
                        isActive
                          ? "bg-accent-primary text-accent-contrast"
                          : "bg-surface-subtle text-ink-primary"
                      }`}
                    >
                      {item.label}
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-5xl flex-1 px-4 py-6">
        {children}
      </main>

      <footer className="border-t border-border-subtle bg-surface-elevated">
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs text-ink-secondary">
          <span className="min-w-0 break-words">euno serverless webradio</span>
          <span className="euno-tabular">Phase 1 Scaffold</span>
        </div>
      </footer>
    </div>
  );
}
