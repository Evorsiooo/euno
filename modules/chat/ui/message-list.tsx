import { useEffect, useRef, type ReactNode } from "react";
import { Button } from "../../../app/shared/ui/button";
import { Skeleton } from "../../../app/shared/ui/loading";
import { ErrorState } from "../../../app/shared/ui/states";
import type { Message } from "../model/api";
import type { ChatState } from "../model/use-messages";

const clock = (ms: number): string => new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" }).format(ms);

/** The messages, newest at the bottom, in a box of their own that follows the newest unless the reader scrolled up. */
export function MessageList({ state, retry, actions }: { state: ChatState; retry: () => void; actions?: (message: Message) => ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const newest = state.status === "ready" ? (state.messages.at(-1)?.id ?? 0) : 0;
  useEffect(() => {
    const element = box.current;
    if (element !== null && following.current) element.scrollTop = element.scrollHeight;
  }, [newest]);
  if (state.status === "loading") return <Skeleton className="h-touch w-full" />;
  if (state.status === "error") {
    return (
      <ErrorState title="Could not load the chat" action={<Button onClick={retry}>Try again</Button>}>
        Check your connection and try again.
      </ErrorState>
    );
  }
  if (state.messages.length === 0) return <p className="rounded-surface border border-line bg-surface p-4 text-fg-muted">No messages yet.</p>;
  const scrolled = () => {
    const element = box.current;
    if (element !== null) following.current = element.scrollHeight - element.scrollTop - element.clientHeight < 40;
  };
  return (
    <div ref={box} onScroll={scrolled} tabIndex={0} role="log" aria-label="Chat messages" className="max-h-80 min-w-0 overflow-y-auto rounded-surface border border-line bg-surface">
      <ul className="flex min-w-0 flex-col">
        {state.messages.map((message) => (
          <li key={message.id} className="flex min-w-0 flex-wrap items-start gap-x-3 gap-y-1 border-b border-line px-3 py-2 last:border-b-0">
            <p className="min-w-0 flex-1 basis-40 break-anywhere">
              <span className="font-semibold">{message.name}</span>
              {message.staff ? <span className="ml-1 rounded-pill bg-accent-soft px-2 text-caption font-semibold">DJ</span> : null}
              <time className="ml-2 text-caption text-fg-muted" dateTime={new Date(message.atUtcMs).toISOString()}>
                {clock(message.atUtcMs)}
              </time>
              <span className="block">{message.text}</span>
            </p>
            {actions?.(message)}
          </li>
        ))}
      </ul>
    </div>
  );
}
