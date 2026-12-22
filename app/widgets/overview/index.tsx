import { useCallback, useEffect, useState, type ReactNode } from "react";
import { send } from "../../entities/http/send";
import { parseTargets } from "../../entities/storage/targets";
import { useStation } from "../../entities/station/station";
import { HOME_FALLBACK, homeFromAnswer, nowFromAnswer, recentFromAnswer, upNextFromAnswer, type OnAirNow } from "../../features/home/model/homeModel";
import { useVisibleRead, type Read } from "../../features/home/model/useVisibleRead";
import { idOf, parseUsage, providerName } from "../../features/limits/model/limits";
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
    <Group title={title} {...(action === null ? {} : { action })}>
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

type Need = { readonly id: string; readonly title: string; readonly detail: string; readonly path: string };

/** What the server itself says needs a person: a counted limit that is near or reached, and full storage. No thresholds of our own. */
async function readNeeds(signal: AbortSignal): Promise<readonly Need[] | null> {
  const [usageReply, storageReply] = await Promise.all([send("GET", "/api/admin/usage", undefined, signal), send("GET", "/api/admin/storage", undefined, signal)]);
  const usage = usageReply?.status === 200 ? parseUsage(usageReply.body) : null;
  const targets = storageReply?.status === 200 ? parseTargets(storageReply.body) : null;
  if (usage === null || targets === null) return null;
  const limits = usage.rows
    .filter((row) => row.state !== "ok")
    .map((row) => ({ id: idOf(row), title: `${row.label} (${providerName(row.provider)})`, detail: row.state === "hard" ? "At the limit" : "Near the limit", path: "/admin/settings/limits" }));
  // Uploads go to any switched-on store with room, so they are only stopped when every such store is full.
  const open = targets.filter((target) => target.enabled && target.usable);
  const full = open.length > 0 && open.every((target) => target.usedBytes >= target.softCapBytes) ? [{ id: "storage", title: "Storage is full", detail: "New uploads are stopped.", path: "/admin/settings/storage" }] : [];
  return [...full, ...limits];
}

function Attention({ onNavigate }: { onNavigate: (path: string) => void }) {
  const [read, setRead] = useState<Read<readonly Need[]>>({ status: "loading" });
  const [round, setRound] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    readNeeds(controller.signal).then(
      (value) => {
        if (!controller.signal.aborted) setRead(value === null ? { status: "error" } : { status: "ready", value });
      },
      () => {
        if (!controller.signal.aborted) setRead({ status: "error" });
      },
    );
    return () => controller.abort();
  }, [round]);
  // Read again on coming back to the page: the person may have just fixed it in another tab.
  useEffect(() => {
    const again = () => {
      if (document.visibilityState === "visible") setRound((n) => n + 1);
    };
    document.addEventListener("visibilitychange", again);
    return () => document.removeEventListener("visibilitychange", again);
  }, []);
  const retry = useCallback(() => {
    setRead({ status: "loading" });
    setRound((n) => n + 1);
  }, []);
  return (
    <List title="Needs attention" action={null} read={read} retry={retry}>
      {(needs) =>
        needs.length === 0 ? (
          <Quiet>Nothing needs you right now.</Quiet>
        ) : (
          needs.map((need) => (
            <Row
              key={need.id}
              title={need.title}
              detail={need.detail}
              action={
                <Button variant="secondary" aria-label={`Open ${need.title}`} onClick={() => onNavigate(need.path)}>
                  Open
                </Button>
              }
            />
          ))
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
      <Attention onNavigate={onNavigate} />
      <OnAir go={go} />
      <ComingUp go={go} />
      <Recent go={go} />
    </>
  );
}
