/** The Studio's Live page with the schedule under it. Only an admin is offered "Take over"; the server checks it again. */
import { useSession } from "../../features/account/model/sessionStore";
import { looksAfterMusic } from "../../entities/session/roles";
import { LiveScreen } from "../../features/studio/ui/live-screen";
import { PastShows } from "../../features/studio/ui/replays-screen";
import type { Addressed } from "../../shared/ui/address";
import { ModuleSlot } from "../module-slot";
import { StudioSchedule } from "../studio-schedule";

export function LivePage({ search, onNavigate }: Addressed) {
  const session = useSession();
  const signedIn = session.status === "signed-in" ? session : null;
  return <LiveScreen isAdmin={signedIn?.role === "admin"} curator={signedIn !== null && looksAfterMusic(signedIn.role)} name={signedIn?.username ?? "You"} onAir={<ModuleSlot id="studio.onair" />} panels={<ModuleSlot id="studio.panel" />} schedule={
        <>
          <StudioSchedule onNavigate={onNavigate} />
          <PastShows path="/studio" search={search} onNavigate={onNavigate} />
        </>
      } />;
}
