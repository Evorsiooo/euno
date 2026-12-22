/** The Admin Overview, put together from the features that have something to say on it. */
import { StationNow } from "../overview";
import { OverviewScreen } from "../../features/setup/ui/overview-screen";
import { UpdateNotice } from "../../features/updates/ui/update-notice";

export function AdminOverview({ onNavigate }: { onNavigate: (path: string) => void }) {
  return <OverviewScreen onNavigate={onNavigate} notice={<UpdateNotice onNavigate={onNavigate} />} station={<StationNow onNavigate={onNavigate} />} />;
}
