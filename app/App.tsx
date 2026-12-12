import { TooltipProvider } from "./shared/ui/tooltip";

/**
 * The app root. The page frames (Public, Studio, Admin) and the showcase page arrive in the
 * next Phase 3 task; until then this renders nothing visible, so the browser tests that load
 * "/" still get an empty page.
 */
export function App() {
  return <TooltipProvider>{null}</TooltipProvider>;
}
