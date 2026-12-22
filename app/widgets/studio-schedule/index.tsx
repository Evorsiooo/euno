import { usePublicSchedule } from "../../features/schedule-public/model/publicSchedule";
import { Button } from "../../shared/ui/button";
import { Group, Row, Rows } from "../../shared/ui/group";
import { Cover } from "../../shared/ui/media";

/* What the schedule says, under Go live: the show that is on now and the ones after it (ux-spec 4.1). */

const SHOWN = 3;

const clock = (ms: number) =>
  new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", ...(new Date(ms).toDateString() === new Date().toDateString() ? {} : { weekday: "short" }) }).format(ms);

/** Nothing is drawn until there is a show to name: going live never depends on the schedule. */
export function StudioSchedule({ onNavigate }: { onNavigate: (path: string) => void }) {
  // Read again each time the page is come back to, as the public schedule is.
  const { state } = usePublicSchedule();
  if (state.status !== "ready") return null;
  const now = Date.now() + state.clockOffsetMs;
  const shows = state.shows.filter((show) => show.endUtcMs > now).slice(0, SHOWN);
  if (shows.length === 0) return null;
  return (
    <Group
      title="On the schedule"
      action={
        <Button variant="secondary" onClick={() => onNavigate("/schedule")}>
          Full schedule
        </Button>
      }
    >
      <Rows>
        {shows.map((show) => (
          <Row
            key={`${show.showId}-${show.startUtcMs}`}
            lead={<Cover url={show.artworkUrl} />}
            title={show.title}
            detail={show.hosts.length === 0 ? "" : `With ${show.hosts.join(", ")}`}
            end={show.startUtcMs <= now ? `Now, until ${clock(show.endUtcMs)}` : clock(show.startUtcMs)}
          />
        ))}
      </Rows>
    </Group>
  );
}
