/** The Listeners page block: copyright complaints and counter-notices, with the dates US law sets (ux-spec 9.3). */
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { send } from "../../../app/entities/http/send";
import { Button } from "../../../app/shared/ui/button";
import { Dialog } from "../../../app/shared/ui/dialog";
import { TextField } from "../../../app/shared/ui/field";
import { LoadingRows } from "../../../app/shared/ui/loading";
import { Notice } from "../../../app/shared/ui/notice";
import { ErrorState, EmptyState } from "../../../app/shared/ui/states";
import { Switch } from "../../../app/shared/ui/toggle";
import { complianceManifest } from "../manifest";
import { addBusinessDays, dayText } from "./days";
import { claimsOf, type Claim } from "./parse";

const PATH = `${complianceManifest.apiPrefix}/claims`;

function useClaims() {
  const [load, setLoad] = useState<"loading" | "error" | readonly Claim[]>("loading");
  const [round, setRound] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    send("GET", PATH, undefined, controller.signal).then(
      (reply) => setLoad((reply?.status === 200 ? claimsOf(reply.body) : null) ?? "error"),
      () => undefined,
    );
    return () => controller.abort();
  }, [round]);
  const reload = useCallback(() => setRound((n) => n + 1), []);
  return { load, reload };
}

const newClaim = (): Claim => ({ id: crypto.randomUUID(), receivedDay: new Date().toISOString().slice(0, 10), claimant: "", about: "", counterDay: "", closed: false });

function ClaimForm({ claim, onDone, onCancel }: { claim: Claim; onDone: () => void; onCancel: () => void }) {
  const [draft, setDraft] = useState(claim);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const change = (part: Partial<Claim>) => (setFailed(false), setDraft((old) => ({ ...old, ...part })));
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    const reply = await send("POST", `${PATH}/save`, draft, new AbortController().signal);
    setSaving(false);
    if (reply?.status === 200) onDone();
    else setFailed(true);
  };
  const ready = draft.receivedDay !== "" && draft.claimant.trim() !== "" && draft.about.trim() !== "";
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onCancel())} title="Copyright complaint" closeLabel="Close">
      <form className="flex min-w-0 flex-col gap-3" onSubmit={(event) => void submit(event)}>
        <TextField label="Received on" type="date" required value={draft.receivedDay} onChange={(e) => change({ receivedDay: e.target.value })} />
        <TextField label="From" required maxLength={200} value={draft.claimant} onChange={(e) => change({ claimant: e.target.value })} />
        <TextField label="What it is about" required maxLength={1000} lines={3} value={draft.about} onChange={(e) => change({ about: e.target.value })} />
        <TextField
          label="Counter-notice received on"
          hint="Leave empty if the uploader has not answered."
          type="date"
          value={draft.counterDay}
          onChange={(e) => change({ counterDay: e.target.value })}
        />
        <Switch label="Settled" checked={draft.closed} onCheckedChange={(closed) => change({ closed })} />
        {failed ? <Notice tone="error">Could not save this. Try again.</Notice> : null}
        <div className="flex justify-end">
          <Button type="submit" variant="primary" disabled={saving || !ready}>
            Save complaint
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function Row({ claim, onOpen }: { claim: Claim; onOpen: () => void }) {
  return (
    <li className="flex min-w-0 flex-wrap items-start justify-between gap-2 border-b border-line py-3">
      <div className="flex min-w-0 flex-1 basis-48 flex-col">
        <span className="break-anywhere font-semibold">{claim.claimant}</span>
        <span className="break-anywhere">{claim.about}</span>
        <span className="text-caption break-anywhere text-fg-muted">
          {claim.closed ? "Settled. " : ""}Received {dayText(claim.receivedDay)}
        </span>
        {claim.counterDay === "" || claim.closed ? null : (
          <span className="text-caption break-anywhere text-fg-muted">
            Put it back between {dayText(addBusinessDays(claim.counterDay, 10))} and {dayText(addBusinessDays(claim.counterDay, 14))}, unless the sender has gone to court.
            Check for public holidays.
          </span>
        )}
      </div>
      <Button onClick={onOpen}>Open</Button>
    </li>
  );
}

export function CopyrightClaims() {
  const { load, reload } = useClaims();
  const [editing, setEditing] = useState<Claim | null>(null);
  if (load === "loading") return <LoadingRows label="Loading complaints" rows={1} />;
  if (load === "error") {
    return (
      <ErrorState compact title="Could not load this" action={<Button onClick={reload}>Try again</Button>}>
        Check your connection and try again.
      </ErrorState>
    );
  }
  return (
    <div className="flex min-w-0 flex-col items-start gap-3">
      <Button onClick={() => setEditing(newClaim())}>Record a complaint</Button>
      <p className="text-caption text-fg-muted">To stop a song playing, open it in the Library and take it off the air. Dates follow US law, 17 U.S.C. 512(g).</p>
      {load.length === 0 ? (
        <EmptyState compact title="No complaints recorded." />
      ) : (
        <ul className="flex w-full min-w-0 flex-col">
          {load.map((claim) => (
            <Row key={claim.id} claim={claim} onOpen={() => setEditing(claim)} />
          ))}
        </ul>
      )}
      {editing === null ? null : <ClaimForm claim={editing} onCancel={() => setEditing(null)} onDone={() => (setEditing(null), reload())} />}
    </div>
  );
}
