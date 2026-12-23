import { useRef, useState, type FormEvent } from "react";
import { Button } from "../../../app/shared/ui/button";
import { TextField } from "../../../app/shared/ui/field";
import { Notice } from "../../../app/shared/ui/notice";
import type { Sent } from "../model/api";
import type { Lengths } from "../model/use-messages";

const TROUBLE = { busy: "Try again in a moment.", refused: "Your message was not sent." } as const;

/** A name and a message. A listener gives a name once and it is remembered; a signed-in DJ writes under their own. */
export function WriteBox({ firstName, fixedName = null, lengths, send }: { firstName: string; fixedName?: string | null; lengths: Lengths; send: (name: string, text: string) => Promise<Sent> }) {
  const [typed, setName] = useState(firstName);
  const name = fixedName ?? typed;
  const [text, setText] = useState("");
  const [trouble, setTrouble] = useState<keyof typeof TROUBLE | null>(null);
  const sending = useRef(false);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (sending.current || name.trim() === "" || text.trim() === "") return;
    sending.current = true;
    setTrouble(null);
    void send(name.trim(), text.trim())
      .then((result) => {
        if (result === "sent") setText("");
        else setTrouble(result);
      })
      .catch(() => undefined)
      .finally(() => {
        sending.current = false;
      });
  };
  return (
    <form onSubmit={submit} className="flex min-w-0 flex-col gap-2">
      <div className="flex min-w-0 flex-wrap items-end gap-2">
        {fixedName === null ? <TextField label="Your name" className="basis-36" maxLength={lengths.name} value={typed} onChange={(event) => setName(event.target.value)} /> : null}
        <TextField label="Message" className="flex-1 basis-48" maxLength={lengths.text} value={text} onChange={(event) => setText(event.target.value)} autoComplete="off" />
        <Button type="submit" variant="strong">
          Send
        </Button>
      </div>
      {trouble === null ? null : <Notice tone="error">{TROUBLE[trouble]}</Notice>}
    </form>
  );
}
