import { useEffect, useRef, useState } from "react";
import { field } from "../../../entities/session/json";
import { Button } from "../../../shared/ui/button";
import { Notice } from "../../../shared/ui/notice";
import { outcomeOf, send } from "../model/libraryApi";
import { previewMessage } from "../model/messages";

type State = { kind: "idle" } | { kind: "loading" } | { kind: "ready"; url: string } | { kind: "failed"; message: string };

/** "Preview" (ux-spec 5.2): plays the track in this browser only, never on air. */
export function Preview({ trackId, title }: { trackId: string; title: string }) {
  const [state, setState] = useState<State>({ kind: "idle" });
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  const load = async () => {
    const controller = new AbortController();
    request.current = controller;
    setState({ kind: "loading" });
    const reply = await send("GET", `/api/admin/library/preview?id=${encodeURIComponent(trackId)}`, undefined, controller.signal).catch(() => undefined);
    if (reply === undefined) return;
    const outcome = outcomeOf(reply);
    const url = field(reply?.body, "url");
    if (outcome.kind === "ok" && typeof url === "string") setState({ kind: "ready", url });
    else setState({ kind: "failed", message: previewMessage(outcome.kind === "ok" ? { kind: "unavailable" } : outcome) });
  };

  if (state.kind === "ready") {
    return (
      <audio controls autoPlay src={state.url} aria-label={`Preview of ${title}`} className="w-full" onError={() => setState({ kind: "failed", message: previewMessage({ kind: "unavailable" }) })} />
    );
  }
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Button onClick={() => void load()} disabled={state.kind === "loading"} focusableWhenDisabled>
        {state.kind === "loading" ? "Loading preview" : "Preview"}
      </Button>
      {state.kind === "failed" ? <Notice tone="error">{state.message}</Notice> : null}
    </div>
  );
}
