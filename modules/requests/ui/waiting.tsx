import { useCallback, useEffect, useRef, useState } from "react";
import { field } from "../../../app/entities/session/json";
import { sessionFetch } from "../../../app/entities/session/sessionFetch";
import { Button } from "../../../app/shared/ui/button";
import { Cover } from "../../../app/shared/ui/media";
import { Notice } from "../../../app/shared/ui/notice";

type Item = { readonly id: string; readonly title: string; readonly artist: string; readonly coverUrl: string | null };
type Waiting = { readonly items: readonly Item[]; readonly live: boolean; readonly desk: boolean };

const isItem = (value: unknown): value is Item => typeof field(value, "id") === "string" && typeof field(value, "title") === "string" && typeof field(value, "artist") === "string";

/** Reads the waiting requests now and then at the station's pace, while the page is on screen. */
function useWaiting() {
  const [waiting, setWaiting] = useState<Waiting | null>(null);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let seconds = 30;
    const look = async (): Promise<void> => {
      if (document.visibilityState === "visible") {
        try {
          const response = await sessionFetch("/api/modules/requests/waiting", { credentials: "same-origin", signal: controller.signal });
          const body: unknown = response.status === 200 ? await response.json() : null;
          const items = field(body, "items");
          const pace = field(body, "checkSeconds");
          if (typeof pace === "number" && pace > 0) seconds = pace;
          if (Array.isArray(items)) setWaiting({ items: items.filter(isItem), live: field(body, "live") === true, desk: field(body, "desk") === true });
          setFailed(!Array.isArray(items));
        } catch {
          if (controller.signal.aborted) return;
          setFailed(true);
        }
      }
      if (!controller.signal.aborted) timer = setTimeout(() => void look(), seconds * 1_000);
    };
    void look();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [round]);
  return { waiting, failed, reload: useCallback(() => setRound((n) => n + 1), []) };
}

async function decide(id: string, action: "play" | "remove"): Promise<string> {
  try {
    const response = await sessionFetch("/api/modules/requests/decide", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id, action }),
      credentials: "same-origin",
    });
    if (response.ok) return "";
    if (response.status !== 409) return "Could not do that. Try again.";
    const code = field(await response.json().catch(() => null), "error", "code");
    return code === "ON_THE_DESK" ? "Load it onto a deck instead." : "Only the DJ on air can do this.";
  } catch {
    return "Could not do that. Try again.";
  }
}

/** The Studio's waiting requests. Nothing shows while none wait. */
export function WaitingRequests() {
  const { waiting, failed, reload } = useWaiting();
  const [trouble, setTrouble] = useState("");
  const busy = useRef(false);
  const press = (id: string, action: "play" | "remove"): void => {
    if (busy.current) return;
    busy.current = true;
    setTrouble("");
    void decide(id, action).then((words) => {
      busy.current = false;
      setTrouble(words);
      reload();
    });
  };
  if (waiting === null && failed) {
    return (
      <div className="flex min-w-0 flex-wrap items-center gap-3">
        <p className="text-fg-muted">Could not load the requests.</p>
        <Button onClick={reload}>Try again</Button>
      </div>
    );
  }
  if (waiting === null || (waiting.items.length === 0 && trouble === "")) return <span data-module-empty hidden />;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {trouble === "" ? null : <Notice tone="warn">{trouble}</Notice>}
      {waiting.desk ? <p className="text-fg-muted">The decks are on. Load these onto a deck yourself, then remove them here.</p> : null}
      <ul aria-label="Waiting requests" className="flex min-w-0 flex-col">
        {waiting.items.map((item) => (
          <li key={item.id} className="flex min-w-0 flex-wrap items-center gap-2 border-b border-line py-2 last:border-b-0">
            <Cover url={item.coverUrl} />
            <span className="flex min-w-32 flex-1 flex-col">
              <span className="min-w-0 font-semibold break-anywhere">{item.title}</span>
              <span className="min-w-0 text-caption break-anywhere text-fg-muted">{item.artist}</span>
            </span>
            {/* Kept together, so on a phone both move under the song's name. */}
            <span className="flex min-w-0 flex-wrap gap-2">
              {waiting.desk ? null : (
                <Button aria-label={`${waiting.live ? "Play next" : "Add to queue"}: ${item.title}`} onClick={() => press(item.id, "play")}>
                  {waiting.live ? "Play next" : "Add to queue"}
                </Button>
              )}
              <Button variant="quiet" aria-label={`Remove ${item.title}`} onClick={() => press(item.id, "remove")}>
                Remove
              </Button>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
