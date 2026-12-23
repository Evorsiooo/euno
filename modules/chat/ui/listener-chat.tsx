import { useRef } from "react";
import { keptName, sendMessage } from "../model/api";
import { useMessages } from "../model/use-messages";
import { MessageList } from "./message-list";
import { WriteBox } from "./write-box";

/** The chat on Home. */
export function ListenerChat() {
  const block = useRef<HTMLDivElement>(null);
  const { state, lengths, retry, changed } = useMessages(block);
  const send = async (name: string, text: string) => {
    const result = await sendMessage(name, text, new AbortController().signal);
    changed(result);
    return result.sent;
  };
  return (
    <div ref={block} className="flex min-w-0 flex-col gap-3">
      <MessageList state={state} retry={retry} />
      <WriteBox lengths={lengths} firstName={keptName()} send={send} />
    </div>
  );
}
