import { useEffect, useState } from "react";
import { Heading } from "../../shared/ui/heading";
import { Tabs } from "../../shared/ui/tabs";
import { BlocksSection } from "./blocks-section";
import { LevelsSection } from "./levels-section";
import { ListsSection } from "./lists-section";
import { TokensSection } from "./tokens-section";

type Theme = "system" | "light" | "dark";

/** Sets the theme the same way the station's own setting will: `data-theme` on the page root. "system" removes it. */
function useTheme(theme: Theme) {
  useEffect(() => {
    const root = document.documentElement;
    if (theme === "system") {
      root.removeAttribute("data-theme");
    } else {
      root.setAttribute("data-theme", theme);
    }
    return () => {
      root.removeAttribute("data-theme");
    };
  }, [theme]);
}

/**
 * The design showcase: a test-only page that shows every token and every shared block, with short and long text,
 * in light and dark. It is not a user screen, has no menu entry, and is not part of a production build (see `App.tsx`).
 * Open it at `/design-showcase` on the development server. The geometry and keyboard tests load it.
 */
export default function Showcase() {
  const [theme, setTheme] = useState<Theme>("system");
  useTheme(theme);
  return (
    <main id="main" className="mx-auto flex w-full min-w-0 max-w-5xl flex-col gap-4 p-4 tablet:p-6">
      <header className="flex min-w-0 flex-col gap-3">
        <Heading level={1} size="display">
          Design showcase
        </Heading>
        <p className="min-w-0 text-fg-muted">Test-only page. Every token and shared block, with short and long text.</p>
        <Tabs
          label="Theme"
          variant="segmented"
          defaultId="system"
          onValueChange={(id) => setTheme(id as Theme)}
          items={[
            { id: "system", label: "System" },
            { id: "light", label: "Light" },
            { id: "dark", label: "Dark" },
          ]}
        />
      </header>
      <TokensSection />
      <BlocksSection />
      <LevelsSection />
      <ListsSection />
    </main>
  );
}
