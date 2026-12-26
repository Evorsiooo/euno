import { dateTimeText } from "../../../app/shared/ui/time";
import { useEffect, useState } from "react";
import { field } from "../../../app/entities/session/json";
import { sessionFetch } from "../../../app/entities/session/sessionFetch";
import { Button } from "../../../app/shared/ui/button";
import { ConfirmDialog } from "../../../app/shared/ui/dialog";
import { TextField } from "../../../app/shared/ui/field";
import { LoadingRows } from "../../../app/shared/ui/loading";
import { SaveBar, Seen } from "../../../app/shared/ui/save-bar";
import { SelectField } from "../../../app/shared/ui/select";
import { Checkbox } from "../../../app/shared/ui/toggle";
import { EVENT_LABELS, EVENTS, type Kind, type WebhookEvent } from "../events";
import { EmptyState, ErrorState } from "../../../app/shared/ui/states";
import { ResultNotice } from "../../../app/shared/ui/result-notice";

const PATH = "/api/modules/webhooks/addresses";

type Address = {
  readonly id: string;
  readonly address: string;
  readonly kind: Kind;
  readonly events: readonly WebhookEvent[];
  readonly lastOk: boolean | null;
  readonly lastStatus: number | null;
  readonly lastAtUtcMs: number | null;
};

type List = { readonly addresses: readonly Address[]; readonly milestones: boolean };

const isAddress = (value: unknown): value is Address => typeof field(value, "id") === "string" && typeof field(value, "address") === "string" && Array.isArray(field(value, "events"));

const send = (path: string, method: string, body: unknown): Promise<Response> =>
  sessionFetch(path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body), credentials: "same-origin" });

const KINDS = [
  { value: "discord", label: "Discord" },
  { value: "json", label: "Another service" },
] as const;

function EventChoices({ chosen, onChange, milestones }: { chosen: ReadonlySet<WebhookEvent>; onChange: (next: ReadonlySet<WebhookEvent>) => void; milestones: boolean }) {
  return (
    <fieldset className="flex min-w-0 flex-col">
      <legend className="text-label font-semibold text-fg">Send a message when</legend>
      {EVENTS.map((event) => (
        <Checkbox
          key={event}
          label={event === "listener.milestone" && !milestones ? `${EVENT_LABELS[event]} (turn on Listener figures first)` : EVENT_LABELS[event]}
          checked={chosen.has(event)}
          onCheckedChange={(on) => onChange(new Set(on ? [...chosen, event] : [...chosen].filter((other) => other !== event)))}
        />
      ))}
    </fieldset>
  );
}

function lastResult({ lastOk, lastStatus, lastAtUtcMs }: Address): string {
  if (lastOk === null || lastAtUtcMs === null) return "Nothing sent yet.";
  const when = dateTimeText(lastAtUtcMs);
  if (lastOk) return `Last message arrived, ${when}.`;
  return lastStatus === 0 ? `Last message got no answer, ${when}.` : `Last message was refused (${lastStatus}), ${when}.`;
}

/** One address, with what it gets. */
function Row({ entry, milestones, changed }: { entry: Address; milestones: boolean; changed: () => void }) {
  const [events, setEvents] = useState<ReadonlySet<WebhookEvent>>(() => new Set(entry.events));
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const dirty = events.size !== entry.events.length || entry.events.some((event) => !events.has(event));
  const name = `${entry.kind === "discord" ? "Discord" : "Service"} ${entry.address}`;
  const run = (work: () => Promise<Response>, after: (body: unknown) => string | null) => {
    setBusy(true);
    setNote(null);
    work()
      .then(async (response) => {
        if (!response.ok) return setNote("That did not work. Try again.");
        setNote(after(await response.json()));
        changed();
      })
      .catch(() => setNote("That did not work. Try again."))
      .finally(() => {
        setBusy(false);
        setSaving(false);
      });
  };
  return (
    <li aria-label={name} className="flex min-w-0 flex-col gap-2 border-b border-line py-3">
      <p className="font-semibold break-anywhere text-fg">{name}</p>
      <p className="text-caption break-anywhere text-fg-muted">{lastResult(entry)}</p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setSaving(true);
          run(() => send(PATH, "PUT", { id: entry.id, events: [...events] }), () => "Saved.");
        }}
      >
        <EventChoices chosen={events} onChange={setEvents} milestones={milestones} />
        <SaveBar dirty={dirty} saving={saving} blocked={events.size === 0} result={null} onDiscard={() => setEvents(new Set(entry.events))} />
      </form>
      <div className="flex min-w-0 flex-wrap gap-2">
        <Button disabled={busy} onClick={() => run(() => send(`${PATH}/test`, "POST", { id: entry.id }), (body) => (field(body, "delivered") === true ? "The test message arrived." : "The test message did not arrive. Check the address."))}>
          Send test
        </Button>
        <Button variant="quiet" disabled={busy} onClick={() => setAsking(true)}>
          Remove
        </Button>
        {/* In the row, so an empty region adds no line of space. */}
        <div aria-live="polite">{note === "Saved." ? <Seen key={note}><ResultNotice result="saved" /></Seen> : null}</div>
      </div>
      <div role="status" className="text-caption font-semibold text-fg empty:hidden">{note === null || note === "Saved." ? null : <Seen key={note}>{note}</Seen>}</div>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title="Remove this address?"
        description={`No more messages are sent to ${entry.address}.`}
        confirmLabel="Remove"
        cancelLabel="Keep"
        onConfirm={() => run(() => send(`${PATH}/remove`, "POST", { id: entry.id }), () => null)}
      />
    </li>
  );
}

function Add({ milestones, added }: { milestones: boolean; added: (secret: string | null) => void }) {
  const [url, setUrl] = useState("");
  const [kind, setKind] = useState<Kind>("discord");
  const [events, setEvents] = useState<ReadonlySet<WebhookEvent>>(() => new Set<WebhookEvent>(["track.changed", "show.started"]));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = () => {
    setBusy(true);
    setError(null);
    send(PATH, "POST", { url: url.trim(), kind, events: [...events] })
      .then(async (response) => {
        if (response.status === 400) return setError("Enter a public address that starts with https://.");
        if (response.status === 409) return setError("No more addresses can be added. Remove one first.");
        if (!response.ok) return setError("Could not add it. Try again.");
        const secret = field(await response.json(), "secret");
        setUrl("");
        added(typeof secret === "string" ? secret : null);
      })
      .catch(() => setError("Could not add it. Try again."))
      .finally(() => setBusy(false));
  };
  return (
    <div role="group" aria-label="Add an address" className="flex min-w-0 flex-col gap-3 pt-3">
      <SelectField label="Where to" name="webhook-kind" options={KINDS} value={kind} onChange={(event) => setKind(event.target.value as Kind)} />
      <TextField
        label="Address"
        type="url"
        value={url}
        onChange={(event) => setUrl(event.target.value)}
        hint={kind === "discord" ? "In Discord: channel settings, Integrations, Webhooks, Copy Webhook URL." : "It gets a signed JSON message for each event."}
        {...(error === null ? {} : { error })}
      />
      <EventChoices chosen={events} onChange={setEvents} milestones={milestones} />
      <Button className="self-start" disabled={busy || url.trim() === "" || events.size === 0} onClick={save}>
        Add address
      </Button>
    </div>
  );
}

/** The addresses that hear about the station (the Modules page). */
export function Webhooks() {
  const [list, setList] = useState<List | "loading" | "error">("loading");
  const [round, setRound] = useState(0);
  const [secret, setSecret] = useState<string | null>(null);
  const reload = () => setRound((n) => n + 1);
  useEffect(() => {
    const controller = new AbortController();
    sessionFetch(PATH, { credentials: "same-origin", signal: controller.signal })
      .then(async (response) => {
        const body: unknown = response.status === 200 ? await response.json() : null;
        const addresses = field(body, "addresses");
        setList(Array.isArray(addresses) ? { addresses: addresses.filter(isAddress), milestones: field(body, "milestones") === true } : "error");
      })
      .catch(() => {
        if (!controller.signal.aborted) setList("error");
      });
    return () => controller.abort();
  }, [round]);
  if (list === "loading") return <LoadingRows label="Loading webhooks" rows={1} />;
  if (list === "error") {
    return (
      <ErrorState compact title="Could not load the addresses" action={<Button onClick={() => { setList("loading"); reload(); }}>Try again</Button>} />
    );
  }
  return (
    <div className="flex min-w-0 flex-col">
      {list.addresses.length === 0 ? (
        <EmptyState compact title="No webhooks yet." />
      ) : (
        <ul className="flex min-w-0 flex-col">
          {list.addresses.map((entry) => (
            <Row key={`${entry.id}:${entry.events.join()}`} entry={entry} milestones={list.milestones} changed={reload} />
          ))}
        </ul>
      )}
      {secret === null ? null : (
        <p role="status" className="pt-3 break-anywhere text-fg">
          Signing secret, shown only now: <code>{secret}</code>
        </p>
      )}
      <Add milestones={list.milestones} added={(next) => { setSecret(next); reload(); }} />
    </div>
  );
}
