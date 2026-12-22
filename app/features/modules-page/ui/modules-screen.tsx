import { EmptyState } from "../../../shared/ui/states";
import { TopBar } from "../../../shared/ui/top-bar";

/** The Admin "Modules" settings page (ux-spec 7). No optional module ships yet, so it only says so. */
export function ModulesScreen() {
  return (
    <>
      <TopBar title="Modules" />
      <div className="min-w-0 p-3 tablet:p-6">
        <EmptyState title="No modules yet" className="max-w-180">
          Modules add extra features to the station. None are available in this version.
        </EmptyState>
      </div>
    </>
  );
}
