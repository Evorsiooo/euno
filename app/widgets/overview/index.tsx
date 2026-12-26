import { timeOfDayText } from "../../shared/ui/time";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { send } from "../../entities/http/send";
import { field } from "../../entities/session/json";
import { parseTargets } from "../../entities/storage/targets";
import { useStation } from "../../entities/station/station";
import { HOME_FALLBACK, homeFromAnswer, nowFromAnswer, recentFromAnswer, upNextFromAnswer, type OnAirNow } from "../../features/home/model/homeModel";
import { useVisibleRead, type Read } from "../../features/home/model/useVisibleRead";
import { idOf, parseUsage, titleOf } from "../../features/limits/model/limits";
import { Button } from "../../shared/ui/button";
import { Group, Row, Rows, type RowLink } from "../../shared/ui/group";
import { Skeleton } from "../../shared/ui/loading";
import { Cover } from "../../shared/ui/media";
import { ErrorState } from "../../shared/ui/states";

/*
 * What the station is doing, on the Admin Overview (ux-spec 5.1): short titled lists, each with the way to act on it.
 * One failed read shows in its own group only.
 */

const clock = timeOfDayText;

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

/** A row that opens the screen where its subject is handled. */
const opens = (path: string, onNavigate: (path: string) => void): RowLink => ({ href: path, onOpen: () => onNavigate(path) });

function Quiet({ children }: { children: ReactNode }) {
  return <li className="min-w-0 px-3.5 py-2.5 break-anywhere text-fg-muted">{children}</li>;
}

/** Who is on the desk, or null when nobody is live or it cannot be told. */
async function liveHost(signal: AbortSignal): Promise<string | null> {
  const reply = await send("GET", "/api/admin/on-air", undefined, signal);
  const name = reply?.status === 200 ? field(reply.body, "hostName") : null;
  return typeof name === "string" && name !== "" ? name : null;
}

/** Read again whenever what is on air changes. */
function useLiveHost(onAir: unknown): string | null {
  const [host, setHost] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    liveHost(controller.signal).then(setHost, () => undefined);
    return () => controller.abort();
  }, [onAir]);
  return host;
}

const onAirDetail = (now: OnAirNow, host: string | null): string =>
  [host !== null ? `Live with ${host}` : now.mode === "live" ? "Live" : "Auto-DJ", now.artist].filter((part) => part !== "").join(" · ");

type ListsProps = { go: (label: string, path: string) => ReactNode; onNavigate: (path: string) => void };

function OnAir({ go, onNavigate }: ListsProps) {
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
  const host = useLiveHost(read.status === "ready" ? read.value.title : null);
  return (
    <List title="On air" action={go("Open Studio", "/studio")} read={read} retry={retry}>
      {(now) => (now.offAir && host === null ? <Quiet>Nothing is on air.</Quiet> : <Row link={opens("/studio", onNavigate)} lead={<Cover url={now.coverUrl} />} title={now.title ?? "Playing now"} detail={onAirDetail(now, host)} />)}
    </List>
  );
}

function ComingUp({ go, onNavigate }: ListsProps) {
  const { requestTimeoutSeconds: timeoutSeconds } = useStation();
  const { read, retry } = useVisibleRead({ path: "/api/schedule", parse: (body) => upNextFromAnswer(body, Date.now()), waitMs: () => null, timeoutSeconds });
  return (
    <List title="Coming up" action={go("Schedule", "/admin/schedule")} read={read} retry={retry}>
      {(shows) =>
        shows.length === 0 ? (
          <Quiet>No shows scheduled.</Quiet>
        ) : (
          shows.map((show) => <Row key={show.key} link={opens("/admin/schedule", onNavigate)} title={show.title} detail={show.hosts.length === 0 ? "" : `With ${show.hosts.join(", ")}`} end={clock(show.startUtcMs)} />)
        )
      }
    </List>
  );
}

function Recent({ go, onNavigate }: ListsProps) {
  const { requestTimeoutSeconds: timeoutSeconds } = useStation();
  const { read, retry } = useVisibleRead({ path: "/api/history/recent", parse: recentFromAnswer, waitMs: () => null, timeoutSeconds });
  return (
    <List title="Recently played" action={go("History", "/admin/history")} read={read} retry={retry}>
      {(entries) =>
        entries.length === 0 ? (
          <Quiet>Nothing has played yet.</Quiet>
        ) : (
          entries.slice(0, 5).map((entry) => <Row key={entry.startedAtUtcMs} link={opens("/admin/history", onNavigate)} lead={<Cover url={null} />} title={entry.title} detail={entry.artist} end={clock(entry.startedAtUtcMs)} />)
        )
      }
    </List>
  );
}

type Need = { readonly id: string; readonly title: string; readonly detail: string; readonly path: string };

type Usage = NonNullable<ReturnType<typeof parseUsage>>;
type Targets = NonNullable<ReturnType<typeof parseTargets>>;

/** Uploads go to any switched-on store with room, so they are only stopped when every such store is full. */
function storageNeeds(targets: Targets, warnAt: unknown): readonly Need[] {
  const open = targets.filter((target) => target.enabled && target.usable);
  const fuller = (percent: number) => open.length > 0 && open.every((target) => target.usedBytes * 100 >= target.softCapBytes * percent);
  const path = "/admin/settings/storage";
  if (fuller(100)) return [{ id: "storage", title: "Storage is full", detail: "New uploads are stopped.", path }];
  return typeof warnAt === "number" && fuller(warnAt) ? [{ id: "storage-near", title: "Storage is nearly full", detail: "New uploads stop when it is full.", path }] : [];
}

/** Listeners lose live voice once no provider has any of its allowance left, unless the admin chose not to pause them. */
function voiceNeeds(usage: Usage, pauses: unknown, setUp: unknown): readonly Need[] {
  // Every provider is counted, but only the ones set up on the host can run out.
  const voice = usage.rows.filter((row) => row.metric.startsWith("voice.") && (!Array.isArray(setUp) || setUp.includes(row.provider)));
  // A provider is used up when any one of its allowances is.
  const providers = [...new Set(voice.map((row) => row.provider))];
  const paused = pauses === true && providers.length > 0 && providers.every((provider) => voice.some((row) => row.provider === provider && row.state === "hard"));
  return paused ? [{ id: "voice", title: "Live voice is paused for listeners", detail: "The voice allowance is used up. Music continues.", path: "/admin/settings/voice" }] : [];
}

/** Shows that would be on at once, for example after the station's time zone changed. */
function overlapNeeds(schedule: unknown): readonly Need[] {
  const shows = field(schedule, "shows");
  if (!Array.isArray(shows)) return [];
  const times = shows.map((show: unknown) => [field(show, "startUtcMs"), field(show, "endUtcMs")] as const);
  const overlaps = times.some(([start, end], i) => times.some(([s, e], j) => i < j && Number(start) < Number(e) && Number(s) < Number(end)));
  return overlaps ? [{ id: "overlap", title: "Two shows overlap", detail: "Check the times in the schedule.", path: "/admin/schedule" }] : [];
}

function limitNeeds(usage: Usage): readonly Need[] {
  return usage.rows
    .filter((row) => row.state !== "ok")
    .map((row) => ({ id: idOf(row), title: titleOf(row), detail: row.state === "hard" ? "At the limit" : "Near the limit", path: "/admin/settings/limits" }));
}

/** A provider changed a plan the station took its numbers from. */
function planNeeds(usage: Usage): readonly Need[] {
  return usage.presets
    .filter((plan) => plan.changes.length > 0)
    .map((plan) => ({ id: `plan-${plan.id}`, title: `${plan.name}: limits changed`, detail: "Check the new numbers.", path: "/admin/settings/limits" }));
}

/** What the server itself says needs a person. The thresholds are the admin's own settings. */
async function readNeeds(signal: AbortSignal): Promise<readonly Need[] | null> {
  const [usageReply, storageReply, warnReply, voiceReply, scheduleReply] = await Promise.all(
    ["/api/admin/usage", "/api/admin/storage", "/api/admin/settings/storage", "/api/admin/settings/voice", "/api/schedule"].map((path) => send("GET", path, undefined, signal)),
  );
  const usage = usageReply?.status === 200 ? parseUsage(usageReply.body) : null;
  const targets = storageReply?.status === 200 ? parseTargets(storageReply.body) : null;
  if (usage === null || targets === null) return null;
  return [
    ...storageNeeds(targets, field(warnReply?.body, "settings", "warnAtPercent")),
    ...voiceNeeds(usage, field(voiceReply?.body, "settings", "pauseListenersWhenExhausted"), field(usageReply?.body, "voiceProviders")),
    ...limitNeeds(usage),
    ...planNeeds(usage),
    ...overlapNeeds(scheduleReply?.body),
  ];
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
          needs.map((need) => <Row key={need.id} link={opens(need.path, onNavigate)} title={need.title} detail={need.detail} />)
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
      <OnAir go={go} onNavigate={onNavigate} />
      <ComingUp go={go} onNavigate={onNavigate} />
      <Recent go={go} onNavigate={onNavigate} />
    </>
  );
}
