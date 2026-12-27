import { useState } from "react";
import { Button } from "../../../shared/ui/button";
import { Dialog } from "../../../shared/ui/dialog";
import { Skeleton } from "../../../shared/ui/loading";
import { Pad } from "../../../shared/ui/pad";
import { SelectField } from "../../../shared/ui/select";
import type { Jingle } from "../model/pads";
import { airMix, useDjVoice, useNow, useStudioMic } from "../model/show";
import { usePads, type PlayingPad } from "../model/usePads";
import { keyHint, useShortcut } from "../model/shortcuts";

function JinglePad({ pad, jingle, playing, press }: { pad: number; jingle: Jingle | null; playing: PlayingPad | undefined; press: () => void }) {
  const now = useNow(playing !== undefined);
  const key = useShortcut(`pad-${pad + 1}`, press);
  const progress = playing === undefined ? null : ((now - playing.startedMs) / playing.durationMs) * 100;
  return <Pad label={jingle?.title ?? "Empty"} empty={jingle === null} keyShortcut={keyHint(key)} progress={progress} onPress={press} />;
}

type ChangeProps = { pads: readonly (Jingle | null)[]; jingles: readonly Jingle[]; assign: (pad: number, id: string) => void; /** No live voice: listeners get the pads late. */ late: boolean };

/** "Change pads": pick the jingle for each pad. */
function ChangePads({ pads, jingles, assign, late }: ChangeProps) {
  const [open, setOpen] = useState(false);
  const options = [{ value: "", label: "Empty" }, ...jingles.map((jingle) => ({ value: jingle.id, label: jingle.title }))];
  return (
    <>
      <Button onClick={() => setOpen(true)}>Change pads</Button>
      <Dialog open={open} onOpenChange={setOpen} title="Change pads" closeLabel="Done" {...(late ? { description: "Without live voice, listeners hear the pads a few seconds late." } : {})}>
        {pads.map((jingle, pad) => (
          <SelectField key={pad} label={`Pad ${pad + 1}`} name={`pad-${pad + 1}`} options={options} value={jingle?.id ?? ""} onChange={(event) => assign(pad, event.target.value)} />
        ))}
      </Dialog>
    </>
  );
}

function NoJingles({ isAdmin }: { isAdmin: boolean }) {
  return (
    <p className="min-w-0 flex-1 text-fg-muted">
      {isAdmin ? "No jingles yet. Mark tracks as jingles in the Library. " : "No jingles yet. Ask an admin to mark tracks as jingles. "}
      {/* A new tab, so the show and the microphone stay as they are. */}
      {isAdmin ? (
        <a href="/admin/library" target="_blank" rel="noopener" className="font-semibold text-fg underline">
          Open the Library
        </a>
      ) : null}
    </p>
  );
}

function Loading() {
  return (
    <div role="status" aria-label="Loading the pads" className="grid flex-1 grid-cols-2 gap-2 tablet:grid-cols-4">
      <Skeleton className="h-touch" />
      <Skeleton className="h-touch" />
    </div>
  );
}

/** The jingle pads of a live show: one row of buttons. */
export function PadsSection({ isAdmin }: { isAdmin: boolean }) {
  const { pads, jingles, failed, refused, playing, retry, press, assign } = usePads();
  const voice = useDjVoice();
  // Read so the dialog's words follow the microphone: there is no mix without one.
  useStudioMic();
  if (pads?.length === 0) return null;
  const late = !airMix.mixed() || voice.status !== "live" || voice.listenersPaused;
  return (
    <section aria-label="Jingle pads" className="flex min-w-0 flex-wrap items-center gap-2 px-3 py-2">
      <h2 className="sr-only">Jingle pads</h2>
      {failed ? (
        <div role="alert" className="flex min-w-0 flex-wrap items-center gap-2">
          <p>Could not load the jingles.</p>
          <Button onClick={retry}>Try again</Button>
        </div>
      ) : null}
      {refused ? (
        <p role="alert" className="min-w-0 basis-full font-semibold">
          Could not play that jingle. Try again.
        </p>
      ) : null}
      {pads === null ? (
        failed ? null : (
          <Loading />
        )
      ) : jingles.length === 0 ? (
        <NoJingles isAdmin={isAdmin} />
      ) : (
        <>
          <ul aria-label="Jingle pads" className="grid min-w-0 flex-1 basis-full grid-cols-2 gap-2 tablet:basis-0 tablet:grid-cols-4 desktop:grid-cols-8">
            {pads.map((jingle, pad) => (
              <JinglePad key={pad} pad={pad} jingle={jingle} playing={playing.find((entry) => entry.pad === pad)} press={() => jingle !== null && void press(pad, jingle)} />
            ))}
          </ul>
          <ChangePads pads={pads} jingles={jingles} assign={assign} late={late} />
        </>
      )}
    </section>
  );
}
