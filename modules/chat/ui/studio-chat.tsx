import { useEffect, useRef, useState } from "react";
import { Button } from "../../../app/shared/ui/button";
import { Notice } from "../../../app/shared/ui/notice";
import { keptName, readOwnName, staffRequest, type Message } from "../model/api";
import { useMessages } from "../model/use-messages";
import { MessageList } from "./message-list";
import { WriteBox } from "./write-box";

/** The chat on the Studio's Live page: the same messages, with Delete and Mute on each. */
export function StudioChat() {
  const block = useRef<HTMLDivElement>(null);
  const { state, lengths, retry, changed } = useMessages(block);
  const [failed, setFailed] = useState(false);
  const [ownName, setOwnName] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void readOwnName(controller.signal)
      .then(setOwnName)
      .catch(() => undefined);
    return () => controller.abort();
  }, []);
  const act = (action: "delete" | "mute", id: number) => {
    void staffRequest(action, { id }).then((result) => {
      setFailed(result.sent !== "sent");
      changed(result);
    });
  };
  const say = async (name: string, text: string) => {
    const result = await staffRequest("say", { name, text });
    changed(result);
    return result.sent;
  };
  const actions = (message: Message) => (
    <span className="flex gap-1">
      <Button variant="quiet" aria-label={`Delete message from ${message.name}`} onClick={() => act("delete", message.id)}>
        Delete
      </Button>
      {message.staff ? null : (
        <Button variant="quiet" aria-label={`Mute ${message.name}`} onClick={() => act("mute", message.id)}>
          Mute
        </Button>
      )}
    </span>
  );
  return (
    <div ref={block} className="flex min-w-0 flex-col gap-3">
      {failed ? <Notice tone="error">That did not work. Try again.</Notice> : null}
      <MessageList state={state} retry={retry} actions={actions} />
      <WriteBox lengths={lengths} firstName={keptName()} fixedName={ownName} send={say} />
    </div>
  );
}
