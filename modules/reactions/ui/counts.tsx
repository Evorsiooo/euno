import { useEffect, useState } from "react";
import { field } from "../../../app/entities/session/json";
import { sessionFetch } from "../../../app/entities/session/sessionFetch";
import { Button } from "../../../app/shared/ui/button";
import { Skeleton } from "../../../app/shared/ui/loading";
import type { ModuleSlotProps } from "../../clientTypes";

type Load = "loading" | "error" | { readonly likes: number; readonly dislikes: number };

function Counts({ trackId }: { trackId: string }) {
  const [load, setLoad] = useState<Load>("loading");
  const [round, setRound] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoad("loading");
    sessionFetch(`/api/modules/reactions/counts?kind=track&id=${encodeURIComponent(trackId)}`, { credentials: "same-origin", signal: controller.signal })
      .then(async (response) => {
        const body: unknown = response.status === 200 ? await response.json() : null;
        const likes = field(body, "likes");
        const dislikes = field(body, "dislikes");
        setLoad(typeof likes === "number" && typeof dislikes === "number" ? { likes, dislikes } : "error");
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoad("error");
      });
    return () => controller.abort();
  }, [trackId, round]);
  if (load === "loading") return <Skeleton className="h-touch w-full" />;
  if (load === "error") {
    return (
      <div className="flex min-w-0 flex-wrap items-center gap-3">
        <p className="text-fg-muted">Could not load this.</p>
        <Button onClick={() => setRound((n) => n + 1)}>Try again</Button>
      </div>
    );
  }
  return (
    <p className="text-fg tabular-nums">
      {load.likes === 1 ? "1 like" : `${load.likes} likes`}, {load.dislikes === 1 ? "1 dislike" : `${load.dislikes} dislikes`}
    </p>
  );
}

/** The two counts of the open track, in the Library. */
export function VoteCounts({ trackId }: ModuleSlotProps) {
  return typeof trackId === "string" ? <Counts key={trackId} trackId={trackId} /> : <span data-module-empty hidden />;
}
