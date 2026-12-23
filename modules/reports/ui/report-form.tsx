import { useEffect, useRef, useState, type FormEvent } from "react";
import type { ModuleSlotProps } from "../../clientTypes";
import { Button } from "../../../app/shared/ui/button";
import { TextField } from "../../../app/shared/ui/field";
import { Notice } from "../../../app/shared/ui/notice";
import { SelectField } from "../../../app/shared/ui/select";
import { NOTE_BOUND, REASON_LABELS, sendReport, type Reason, type Sent } from "../model/api";

const OPTIONS = Object.entries(REASON_LABELS).map(([value, label]) => ({ value, label }));
const TROUBLE = { busy: "Try again in a moment.", long: "Your note is too long. Shorten it and send again.", failed: "Your report was not sent. Try again." } as const;

/** "Report a problem": closed until asked for, so the player stays about listening. */
export function ReportForm({ trackId = null, replayId = null }: ModuleSlotProps) {
  const [step, setStep] = useState<"closed" | "open" | "sent">("closed");
  const [reason, setReason] = useState<Reason>("sound");
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [trouble, setTrouble] = useState<Exclude<Sent, "sent"> | null>(null);
  const leaving = useRef<AbortController | null>(null);
  // The track that was on when the person opened the form: it may have changed by the time they send.
  const about = useRef<string | null>(null);
  useEffect(() => () => leaving.current?.abort(), []);

  if (step === "sent") return <Notice tone="synced">Thank you. The station has your report.</Notice>;
  if (step === "closed") {
    const open = () => {
      about.current = trackId;
      setStep("open");
    };
    return (
      <Button className="self-start" onClick={open}>
        Report a problem
      </Button>
    );
  }
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (sending) return;
    const controller = new AbortController();
    leaving.current = controller;
    setSending(true);
    setTrouble(null);
    sendReport({ reason, note: note.trim(), trackId: about.current, replayId }, controller.signal)
      .then((result) => {
        setSending(false);
        if (result === "sent") setStep("sent");
        else setTrouble(result);
      })
      .catch(() => undefined);
  };
  return (
    <form onSubmit={submit} className="flex min-w-0 flex-col gap-3">
      <SelectField label="What is wrong" options={OPTIONS} value={reason} onChange={(event) => setReason(event.target.value as Reason)} />
      <TextField label="Note (optional)" lines={3} maxLength={NOTE_BOUND} value={note} onChange={(event) => setNote(event.target.value)} />
      {trouble === null ? null : <Notice tone="error">{TROUBLE[trouble]}</Notice>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="strong" disabled={sending} focusableWhenDisabled>
          {sending ? "Sending" : "Send report"}
        </Button>
        <Button variant="quiet" onClick={() => setStep("closed")}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
