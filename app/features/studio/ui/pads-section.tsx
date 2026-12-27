import { useState } from "react";
import { Button } from "../../../shared/ui/button";
import { Dialog } from "../../../shared/ui/dialog";
import { Skeleton } from "../../../shared/ui/loading";
import { Notice } from "../../../shared/ui/notice";
import { Pad } from "../../../shared/ui/pad";
import { SelectField } from "../../../shared/ui/select";
import { EmptyState, ErrorState } from "../../../shared/ui/states";
import { Panel } from "../../../shared/ui/workspace";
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

type ChangeProps = { pads: readonly (Jingle | null)[]; jingles: readonly Jingle[]; assign: (pad: number, id: string) => void };

/** "Change pads": pick the jingle for each pad. */
function ChangePads({ pads, jingles, assign }: ChangeProps) {
  const [open, setOpen] = useState(false);
  const options = [{ value: "", label: "Empty" }, ...jingles.map((jingle) => ({ value: jingle.id, label: jingle.title }))];
  return (
    <>
      <Button onClick={() => setOpen(true)}>Change pads</Button>
      <Dialog open={open} onOpenChange={setOpen} title="Change pads" closeLabel="Done">
        {pads.map((jingle, pad) => (
          <SelectField key={pad} label={`Pad ${pad + 1}`} name={`pad-${pad + 1}`} options={options} value={jingle?.id ?? ""} onChange={(event) => assign(pad, event.target.value)} />
        ))}
      </Dialog>
    </>
  );
}

function NoJingles({ curator }: { curator: boolean }) {
  // A new tab, so the show and the microphone stay as they are.
  const action = (
    <a href="/admin/library" target="_blank" rel="noopener" className="font-semibold underline">
      Open the Library
    </a>
  );
  return (
    <EmptyState compact title="No jingles yet." {...(curator ? { action } : {})}>
      {curator ? "Mark tracks as jingles in the Library." : "Mark tracks as jingles in the Library. Ask an admin."}
    </EmptyState>
  );
}

/** The jingle pads of a live show. */
/** When listeners hear a jingle: a warning if late, above or below the pads, else a quiet line below them. */
function Timing({ unheard, first, last = false }: { unheard: boolean; first: boolean; last?: boolean }) {
  if (unheard) return first ? <Notice tone="warn">Without live voice, listeners hear the pads a few seconds late.</Notice> : null;
  return last ? <p className="text-caption text-fg-muted">Listeners hear a jingle as you press it.</p> : null;
}

/** `noticeLast`: where there is little height, the pads come before the words about them. */
export function PadsSection({ curator, noticeLast = false }: { curator: boolean; noticeLast?: boolean }) {
  const { pads, jingles, failed, refused, playing, retry, press, assign } = usePads();
  const voice = useDjVoice();
  // Read so the notice follows the microphone: there is no mix without one.
  useStudioMic();
  if (pads?.length === 0) return null;
  const unheard = !airMix.mixed() || voice.status !== "live" || voice.listenersPaused;
  return (
    <Panel title="Jingle pads">
      <Timing unheard={unheard} first={!noticeLast} />
      {failed ? (
        <ErrorState compact title="Could not load the jingles" action={<Button onClick={retry}>Try again</Button>}>
          Your microphone still works.
        </ErrorState>
      ) : null}
      {refused ? <Notice tone="error">Could not play that jingle. Try again.</Notice> : null}
      {pads === null ? (
        failed ? null : (
          <div role="status" aria-label="Loading the pads" className="grid grid-cols-2 gap-2">
            <Skeleton className="h-24" />
            <Skeleton className="h-24" />
          </div>
        )
      ) : jingles.length === 0 ? (
        <NoJingles curator={curator} />
      ) : (
        <>
          <div className="@container min-w-0">
          <ul aria-label="Jingle pads" className="grid min-w-0 grid-cols-2 gap-2 @max-cramped:grid-cols-1">
            {pads.map((jingle, pad) => (
              <JinglePad key={pad} pad={pad} jingle={jingle} playing={playing.find((entry) => entry.pad === pad)} press={() => jingle !== null && void press(pad, jingle)} />
            ))}
          </ul>
        </div>
          <div>
            <ChangePads pads={pads} jingles={jingles} assign={assign} />
          </div>
        </>
      )}
      <Timing unheard={unheard} first={noticeLast} last />
    </Panel>
  );
}
