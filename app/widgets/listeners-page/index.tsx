/** The Admin "Listeners" page (ux-spec 9.2): what the switched-on modules show about listeners, one block each. */
import { EmptyState } from "../../shared/ui/states";
import { TopBar } from "../../shared/ui/top-bar";
import { ModuleSlot } from "../module-slot";

export function ListenersPage() {
  return (
    <>
      <TopBar title="Listeners" />
      <div className="min-w-0 p-3 tablet:p-6">
        <ModuleSlot
          id="admin.listeners"
          empty={
            <EmptyState title="Nothing to show yet" className="max-w-180">
              Turn on a module in Settings, Modules.
            </EmptyState>
          }
        />
      </div>
    </>
  );
}
