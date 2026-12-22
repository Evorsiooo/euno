/** The Studio's Live page with the schedule under it. Only an admin is offered "Take over"; the server checks it again. */
import { useSession } from "../../features/account/model/sessionStore";
import { LiveScreen } from "../../features/studio/ui/live-screen";
import { StudioSchedule } from "../studio-schedule";

export function LivePage({ onNavigate }: { onNavigate: (path: string) => void }) {
  const session = useSession();
  const signedIn = session.status === "signed-in" ? session : null;
  return <LiveScreen isAdmin={signedIn?.role === "admin"} name={signedIn?.username ?? "You"} schedule={<StudioSchedule onNavigate={onNavigate} />} />;
}
