/** What the Library's "Edit track" column shows: the track's rights details, and taking it off the air (ux-spec 9.3). */
import { useEffect, useState } from "react";
import { send } from "../../../app/entities/http/send";
import { Button } from "../../../app/shared/ui/button";
import { ConfirmDialog } from "../../../app/shared/ui/dialog";
import { TextField } from "../../../app/shared/ui/field";
import { LoadingRows } from "../../../app/shared/ui/loading";
import { Notice } from "../../../app/shared/ui/notice";
import { SaveBar } from "../../../app/shared/ui/save-bar";
import { ErrorState } from "../../../app/shared/ui/states";
import type { ModuleSlotProps } from "../../clientTypes";
import { complianceManifest } from "../manifest";
import { rightsOf } from "./parse";
import { ResultNotice } from "../../../app/shared/ui/result-notice";

const PATH = `${complianceManifest.apiPrefix}/track`;
type Track = NonNullable<ReturnType<typeof rightsOf>>;

function useTrack(trackId: string) {
  const [load, setLoad] = useState<"loading" | "error" | "hidden" | Track>("loading");
  const [round, setRound] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoad("loading");
    send("GET", `${PATH}?trackId=${encodeURIComponent(trackId)}`, undefined, controller.signal).then(
      // Rights details are an admin's; for anyone else who may edit the Library the part is simply not there.
      (reply) => setLoad(reply?.status === 403 ? "hidden" : ((reply?.status === 200 ? rightsOf(reply.body) : null) ?? "error")),
      () => undefined,
    );
    return () => controller.abort();
  }, [trackId, round]);
  return { load, setLoad, retry: () => setRound((n) => n + 1) };
}

async function post(path: string, body: unknown): Promise<boolean> {
  const reply = await send("POST", path, body, new AbortController().signal);
  return reply?.status === 200;
}

function Details({ trackId, track, onChange }: { trackId: string; track: Track; onChange: (track: Track) => void }) {
  const [isrc, setIsrc] = useState(track.isrc);
  const [label, setLabel] = useState(track.label);
  const [note, setNote] = useState<"saved" | "failed" | null>(null);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const badIsrc = !/^([A-Za-z]{2}[A-Za-z0-9]{3}\d{7})?$/.test(isrc.replace(/[\s-]/g, ""));

  const run = async (work: () => Promise<boolean>, done: () => void) => {
    setBusy(true);
    setNote(null);
    const ok = await work();
    setBusy(false);
    if (ok) done();
    else setNote("failed");
  };
  const save = () =>
    void run(
      () => post(`${PATH}/rights`, { trackId, isrc, label }),
      () => {
        setNote("saved");
        onChange({ ...track, isrc, label });
      },
    );
  const block = (blocked: boolean) => void run(() => post(`${PATH}/block`, { trackId, blocked }), () => onChange({ ...track, blocked }));

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {track.blocked ? (
        <Notice tone="warn" title="Off the air">
          Listeners do not hear this track. The file stays in storage until you delete the track.
        </Notice>
      ) : null}
      <form
        noValidate
        aria-label="Rights details"
        className="flex min-w-0 flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <TextField
          label="ISRC"
          hint="The recording's 12-character code, if you know it."
          value={isrc}
          onChange={(e) => (setIsrc(e.target.value), setNote(null))}
          {...(badIsrc ? { error: "An ISRC has 2 letters, 3 letters or digits, then 7 digits." } : {})}
        />
        <TextField label="Record label" value={label} maxLength={200} onChange={(e) => (setLabel(e.target.value), setNote(null))} />
        <SaveBar
          dirty={isrc !== track.isrc || label !== track.label}
          saving={busy}
          blocked={badIsrc}
          result={null}
          onDiscard={() => {
            setIsrc(track.isrc);
            setLabel(track.label);
            setNote(null);
          }}
        />
      </form>
      {note === null ? null : note === "saved" ? <ResultNotice result="saved" /> : <Notice tone="error">That did not work. Try again.</Notice>}
      <div className="flex min-w-0 flex-wrap gap-2">
        {track.blocked ? (
          <Button disabled={busy} onClick={() => block(false)}>
            Put back on the air
          </Button>
        ) : (
          <Button variant="danger" disabled={busy} onClick={() => setAsking(true)}>
            Take off the air
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title="Take this track off the air?"
        description="It leaves what is about to play and is not played again until you put it back."
        confirmLabel="Take off the air"
        cancelLabel="Keep playing it"
        onConfirm={() => (setAsking(false), block(true))}
      />
    </div>
  );
}

export function TrackRights({ trackId }: ModuleSlotProps) {
  return trackId === undefined || trackId === null ? null : <Loaded key={trackId} trackId={trackId} />;
}

function Loaded({ trackId }: { trackId: string }) {
  const { load, setLoad, retry } = useTrack(trackId);
  if (load === "loading") return <LoadingRows label="Loading rights details" rows={1} />;
  if (load === "hidden") return <span data-module-empty hidden />;
  if (load === "error") {
    return (
      <ErrorState compact title="Could not load this" action={<Button onClick={retry}>Try again</Button>}>
        Check your connection and try again.
      </ErrorState>
    );
  }
  return <Details trackId={trackId} track={load} onChange={setLoad} />;
}
