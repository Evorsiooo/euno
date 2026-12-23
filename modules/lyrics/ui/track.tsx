import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { field } from "../../../app/entities/session/json";
import { sessionFetch } from "../../../app/entities/session/sessionFetch";
import { Button } from "../../../app/shared/ui/button";
import { Skeleton } from "../../../app/shared/ui/loading";
import type { ModuleSlotProps } from "../../clientTypes";
import type { LyricLine } from "../parse";
import { linesOf } from "./lines";

const PATH = "/api/modules/lyrics/track";
/** Lines shown here as a check that the right file went to the right song. */
const PREVIEW = 4;

type Entry = { readonly source: string; readonly lines: readonly LyricLine[] };
type Load = "loading" | "error" | Entry;

const entryOf = (body: unknown): Load => {
  const source = field(body, "source");
  const lines = linesOf(body);
  return typeof source === "string" && lines !== null ? { source, lines } : "error";
};

const send = (path: string, method: string, body: unknown): Promise<Response> =>
  sessionFetch(path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body), credentials: "same-origin" });

function status({ source, lines }: Entry): string {
  if (lines.length === 0) return source === "off" ? "No lyrics. They are not looked up for this track." : "No lyrics yet.";
  return source === "lrclib" ? "Found on lrclib.net." : "From your file.";
}

function Editor({ trackId }: { trackId: string }) {
  const [load, setLoad] = useState<Load>("loading");
  const [round, setRound] = useState(0);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    setLoad("loading");
    sessionFetch(`${PATH}?trackId=${encodeURIComponent(trackId)}`, { credentials: "same-origin", signal: controller.signal })
      .then(async (response) => setLoad(entryOf(response.ok ? await response.json() : null)))
      .catch(() => {
        if (!controller.signal.aborted) setLoad("error");
      });
    return () => controller.abort();
  }, [trackId, round]);

  const run = (work: () => Promise<void>) => {
    setBusy(true);
    setFailed(null);
    work()
      .catch(() => setFailed("Could not save. Try again."))
      .finally(() => setBusy(false));
  };
  const upload = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // The same file can be chosen again after a fix.
    event.target.value = "";
    if (file === undefined) return;
    run(async () => {
      const response = await send(PATH, "PUT", { trackId, text: await file.text() });
      if (response.status === 400 || response.status === 413) setFailed("That file is too large or has no words in it.");
      else if (!response.ok) setFailed("Could not save. Try again.");
      else setLoad(entryOf(await response.json()));
    });
  };
  const remove = (lookAgain: boolean) =>
    run(async () => {
      if (!(await send(`${PATH}/remove`, "POST", { trackId, lookAgain })).ok) setFailed("Could not save. Try again.");
      else setRound((n) => n + 1);
    });

  if (load === "loading") return <Skeleton className="h-touch w-full" />;
  if (load === "error") {
    return (
      <div className="flex min-w-0 flex-wrap items-center gap-3">
        <p className="text-fg-muted">Could not load the lyrics.</p>
        <Button onClick={() => setRound((n) => n + 1)}>Try again</Button>
      </div>
    );
  }
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <p className="text-fg-muted">{status(load)}</p>
      {load.lines.length === 0 ? null : (
        <p className="line-clamp-4 whitespace-pre-line break-anywhere text-fg">{load.lines.slice(0, PREVIEW).map((line) => line.text).join("\n")}</p>
      )}
      <div className="flex min-w-0 flex-wrap gap-2">
        <Button disabled={busy} onClick={() => input.current?.click()}>
          Upload lyrics file
        </Button>
        {load.lines.length > 0 ? (
          <Button disabled={busy} onClick={() => remove(false)}>
            Remove lyrics
          </Button>
        ) : null}
        {load.source === "off" ? (
          <Button disabled={busy} onClick={() => remove(true)}>
            Look them up again
          </Button>
        ) : null}
      </div>
      <p className="text-caption text-fg-muted">LRC, TTML or plain text.</p>
      <input ref={input} type="file" accept=".lrc,.ttml,.xml,.txt,text/plain,application/ttml+xml" hidden onChange={upload} />
      {failed === null ? null : <p role="alert" className="font-semibold text-error">{failed}</p>}
    </div>
  );
}

/** A track's lyrics, under its details in the Library. */
export function TrackLyrics({ trackId }: ModuleSlotProps) {
  return typeof trackId === "string" ? <Editor key={trackId} trackId={trackId} /> : <span data-module-empty hidden />;
}
