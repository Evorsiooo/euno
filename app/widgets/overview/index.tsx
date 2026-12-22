import type { ReactNode } from "react";
import { useStation } from "../../entities/station/station";
import { HOME_FALLBACK, homeFromAnswer, nowFromAnswer, recentFromAnswer, upNextFromAnswer, type OnAirNow } from "../../features/home/model/homeModel";
import { useVisibleRead, type Read } from "../../features/home/model/useVisibleRead";
import { Button } from "../../shared/ui/button";
import { Group, Row, Rows } from "../../shared/ui/group";
import { Skeleton } from "../../shared/ui/loading";
import { Cover } from "../../shared/ui/media";
import { ErrorState } from "../../shared/ui/states";

/*
 * What the station is doing, on the Admin Overview (ux-spec 5.1): short titled lists, each with the way to act on it.
 * One failed read shows in its own group only.
 */

const clock = (ms: number) =>
  new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", ...(new Date(ms).toDateString() === new Date().toDateString() ? {} : { weekday: "short" }) }).format(ms);

type ListProps<T> = { title: string; action: ReactNode; read: Read<T>; retry: () => void; children: (value: T) => ReactNode };

function List<T>({ title, action, read, retry, children }: ListProps<T>) {
  return (
    <Group title={title} action={action}>
      {read.status === "loading" ? (
        <div role="status" aria-label={`Loading ${title}`} className="flex flex-col gap-2">
          <Skeleton className="h-touch w-full" />
        </div>
      ) : read.status === "error" ? (
        <ErrorState title="Could not load this." action={<Button onClick={retry}>Try again</Button>}>
          Check your connection.
        </ErrorState>
      ) : (
        <Rows>{children(read.value)}</Rows>
      )}
    </Group>
  );
}

function Quiet({ children }: { children: ReactNode }) {
  return <li className="min-w-0 px-3.5 py-2.5 break-anywhere text-fg-muted">{children}</li>;
}

function OnAir({ go }: { go: (label: string, path: string) => ReactNode }) {
  const { requestTimeoutSeconds: timeoutSeconds } = useStation();
  // The same admin settings, and the same slowing down off air, as the public Home.
  const settings = useVisibleRead({ path: "/api/station-settings", parse: homeFromAnswer, waitMs: () => null, timeoutSeconds });
  const { refreshMs, offAirMaxMs } = settings.read.status === "ready" ? settings.read.value : HOME_FALLBACK;
  const { read, retry } = useVisibleRead<OnAirNow>({
    path: "/api/now-playing",
    parse: nowFromAnswer,
    isQuiet: (now) => now.offAir,
    waitMs: (_, quiet) => Math.min(refreshMs * 2 ** Math.max(0, quiet - 1), Math.max(refreshMs, offAirMaxMs)),
    timeoutSeconds,
  });
  return (
    <List title="On air" action={go("Open Studio", "/studio")} read={read} retry={retry}>
      {(now) => (now.offAir ? <Quiet>Nothing is on air.</Quiet> : <Row lead={<Cover url={now.coverUrl} />} title={now.title ?? "Playing now"} detail={now.artist} />)}
    </List>
  );
}

function ComingUp({ go }: { go: (label: string, path: string) => ReactNode }) {
  const { requestTimeoutSeconds: timeoutSeconds } = useStation();
  const { read, retry } = useVisibleRead({ path: "/api/schedule", parse: (body) => upNextFromAnswer(body, Date.now()), waitMs: () => null, timeoutSeconds });
  return (
    <List title="Coming up" action={go("Schedule", "/admin/schedule")} read={read} retry={retry}>
      {(shows) =>
        shows.length === 0 ? (
          <Quiet>No shows scheduled.</Quiet>
        ) : (
          shows.map((show) => <Row key={show.key} title={show.title} detail={show.hosts.length === 0 ? "" : `With ${show.hosts.join(", ")}`} end={clock(show.startUtcMs)} />)
        )
      }
    </List>
  );
}

function Recent({ go }: { go: (label: string, path: string) => ReactNode }) {
  const { requestTimeoutSeconds: timeoutSeconds } = useStation();
  const { read, retry } = useVisibleRead({ path: "/api/history/recent", parse: recentFromAnswer, waitMs: () => null, timeoutSeconds });
  return (
    <List title="Recently played" action={go("History", "/admin/history")} read={read} retry={retry}>
      {(entries) =>
        entries.length === 0 ? (
          <Quiet>Nothing has played yet.</Quiet>
        ) : (
          entries.slice(0, 5).map((entry) => <Row key={entry.startedAtUtcMs} lead={<Cover url={null} />} title={entry.title} detail={entry.artist} end={clock(entry.startedAtUtcMs)} />)
        )
      }
    </List>
  );
}

export function StationNow({ onNavigate }: { onNavigate: (path: string) => void }) {
  const go = (label: string, path: string) => (
    <Button variant="secondary" onClick={() => onNavigate(path)}>
      {label}
    </Button>
  );
  return (
    <>
      <OnAir go={go} />
      <ComingUp go={go} />
      <Recent go={go} />
    </>
  );
}
