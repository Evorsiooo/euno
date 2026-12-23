import { useRef, useState } from "react";
import { timedFetch } from "../../../app/entities/session/timedFetch";
import { Button } from "../../../app/shared/ui/button";
import type { ModuleSlotProps } from "../../clientTypes";
import { pressed, rememberedVote, rememberVote, voterId, type Vote } from "../model/voting";

type Target = { readonly kind: "track" | "replay"; readonly id: string };

/** A browser with storage switched off still votes; it forgets on reload. */
function store(): Pick<Storage, "getItem" | "setItem"> {
  try {
    return window.localStorage;
  } catch {
    return { getItem: () => null, setItem: () => undefined };
  }
}

async function send(target: Target, value: Vote): Promise<boolean> {
  const response = await timedFetch("/api/modules/reactions/vote", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...target, voter: voterId(store(), () => crypto.randomUUID()), value }),
  });
  return response.ok;
}

function Buttons({ target }: { target: Target }) {
  const key = `${target.kind}:${target.id}`;
  const [vote, setVote] = useState<Vote>(() => rememberedVote(store(), key));
  const [failed, setFailed] = useState(false);
  const sending = useRef(false);

  const press = (which: 1 | -1): void => {
    if (sending.current) return;
    sending.current = true;
    const before = vote;
    const next = pressed(before, which);
    setVote(next);
    setFailed(false);
    void send(target, next)
      .catch(() => false)
      .then((ok) => {
        sending.current = false;
        if (ok) return rememberVote(store(), key, next);
        setVote(before);
        setFailed(true);
      });
  };
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex min-w-0 flex-wrap gap-2">
        <Button aria-pressed={vote === 1} variant={vote === 1 ? "strong" : "secondary"} onClick={() => press(1)}>
          Like
        </Button>
        <Button aria-pressed={vote === -1} variant={vote === -1 ? "strong" : "secondary"} onClick={() => press(-1)}>
          Dislike
        </Button>
      </div>
      <p role="status" className="text-caption text-fg-muted empty:hidden">
        {failed ? "Try again in a moment." : ""}
      </p>
    </div>
  );
}

/** Like and Dislike for the track playing, or for a replay. Nothing while the screen knows neither. */
export function VoteButtons({ trackId, replayId }: ModuleSlotProps) {
  const target: Target | null = typeof replayId === "string" ? { kind: "replay", id: replayId } : typeof trackId === "string" ? { kind: "track", id: trackId } : null;
  if (target === null) return <span data-module-empty hidden />;
  // Keyed, so the next track starts from its own remembered vote.
  return <Buttons key={`${target.kind}:${target.id}`} target={target} />;
}
