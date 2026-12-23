import { useEffect, useState, useSyncExternalStore, type FormEvent } from "react";
import { setOnCall } from "../../../app/entities/voice/onCall";
import { loadPublisher } from "../../../app/entities/voice/publish";
import { Button } from "../../../app/shared/ui/button";
import { TextField } from "../../../app/shared/ui/field";
import { Notice } from "../../../app/shared/ui/notice";
import { askToCall, leaveCall, NAME_BOUND, readCallJoin, readMine, readOpen } from "../model/api";
import { createCall, type CallState } from "../model/call";

const call = createCall({
  microphone: async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    const [track] = stream.getAudioTracks();
    if (track === undefined) throw new Error("no microphone");
    return track;
  },
  ask: askToCall,
  mine: readMine,
  join: readCallJoin,
  leave: leaveCall,
  loadPublisher,
  onAir: setOnCall,
});

/** Whether the show takes calls, looked at again now and then while the page is in view. */
function useOpen(): { readonly open: boolean; readonly nameMax: number } {
  const [open, setOpen] = useState(false);
  const [nameMax, setNameMax] = useState(NAME_BOUND);
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let seconds: number | null = null;
    const look = async () => {
      if (document.visibilityState === "visible" || seconds === null) {
        const found = await readOpen(controller.signal);
        if (controller.signal.aborted) return;
        if (found !== null) {
          seconds = found.seconds;
          setOpen(found.open);
          setNameMax(found.nameMax);
        }
      }
      // Until a first answer there is no interval to use: a failed read is left at that.
      if (seconds !== null) timer = setTimeout(() => void look(), seconds * 1_000);
    };
    void look();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, []);
  return { open, nameMax };
}

const TROUBLE = { mic: "Your microphone could not be used. Allow it in the browser and try again.", refused: "Your call could not be placed. Try again in a moment." } as const;

function AskForm({ trouble, nameMax }: { trouble?: keyof typeof TROUBLE; nameMax: number }) {
  const [name, setName] = useState("");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim() !== "") void call.start(name.trim());
  };
  return (
    <form onSubmit={submit} className="flex min-w-0 flex-col gap-2">
      <div className="flex min-w-0 flex-wrap items-end gap-2">
        <TextField label="Your name" className="flex-1 basis-48" maxLength={nameMax} value={name} onChange={(event) => setName(event.target.value)} />
        <Button type="submit" variant="strong">
          Call
        </Button>
      </div>
      <p className="text-caption text-fg-muted">The DJ decides who goes on air. A show can be recorded. Headphones stop echo.</p>
      {trouble === undefined ? null : <Notice tone="error">{TROUBLE[trouble]}</Notice>}
    </form>
  );
}

function OnCall({ state }: { state: Exclude<CallState, { step: "idle" }> }) {
  if (state.step === "over") {
    return (
      <div className="flex min-w-0 flex-wrap items-center gap-3">
        <p>The call has ended.</p>
        <Button onClick={() => call.hangUp()}>Close</Button>
      </div>
    );
  }
  const words = state.step === "asking" ? "Calling" : state.step === "waiting" ? "Waiting for the DJ." : !state.connected ? "Connecting you." : state.muted ? "The DJ muted you." : "You are on air.";
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-3 rounded-surface border border-line bg-surface p-4">
      <p role="status" className="min-w-0 flex-1 font-semibold break-anywhere">
        {words}
      </p>
      <Button variant="end" onClick={() => call.hangUp()}>
        Leave
      </Button>
    </div>
  );
}

/** "Call the show" on Home. While no DJ takes calls the whole block is left out. */
export function CallerBox() {
  const { open, nameMax } = useOpen();
  const state = useSyncExternalStore(call.subscribe, call.state);
  useEffect(() => () => call.hangUp(), []);
  if (state.step !== "idle") return <OnCall state={state} />;
  if (!open) return <span hidden data-module-empty />;
  return <AskForm nameMax={nameMax} {...(state.trouble === undefined ? {} : { trouble: state.trouble })} />;
}
