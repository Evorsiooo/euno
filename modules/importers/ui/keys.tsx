import { dateText } from "../../../app/shared/ui/time";
import { useEffect, useState, type FormEvent } from "react";
import { field } from "../../../app/entities/session/json";
import { useStation } from "../../../app/entities/station/station";
import { sessionFetch } from "../../../app/entities/session/sessionFetch";
import { Button } from "../../../app/shared/ui/button";
import { ConfirmDialog } from "../../../app/shared/ui/dialog";
import { TextField } from "../../../app/shared/ui/field";
import { Skeleton } from "../../../app/shared/ui/loading";
import { Notice } from "../../../app/shared/ui/notice";

type Key = { readonly id: string; readonly name: string; readonly createdAtUtcMs: number; readonly lastUsedAtUtcMs: number | null };

const isKey = (value: unknown): value is Key => typeof field(value, "id") === "string" && typeof field(value, "name") === "string" && typeof field(value, "createdAtUtcMs") === "number";

const PATH = "/api/modules/importers/keys";
const post = (path: string, body: unknown) => sessionFetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), credentials: "same-origin" });

/** The new key, which can be read only now. */
function Made({ secret }: { secret: string }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  const copy = () => {
    // The clipboard is missing outside secure pages and some in-app browsers, and then the call throws at once.
    new Promise<void>((resolve, reject) => {
      navigator.clipboard.writeText(secret).then(resolve, reject);
    }).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  };
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <p className="min-w-0 rounded-control bg-surface-muted p-3 font-mono text-body break-anywhere text-fg select-all">{secret}</p>
      <p className="text-fg-muted">Copy it now. It is shown only once.</p>
      {copied === true ? <Notice tone="synced">Key copied.</Notice> : null}
      {copied === false ? <Notice tone="warn">Could not copy. Select the key and copy it by hand.</Notice> : null}
      <Button className="self-start" onClick={copy}>
        Copy key
      </Button>
    </div>
  );
}

function Row({ entry, onRemove }: { entry: Key; onRemove: (id: string) => void }) {
  return (
    <li className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line py-2">
      <span className="min-w-0 flex-1">
        <span className="block font-semibold break-anywhere">{entry.name}</span>
        <span className="block text-caption text-fg-muted">
          Made {dateText(entry.createdAtUtcMs)}. {entry.lastUsedAtUtcMs === null ? "Never used." : `Last used ${dateText(entry.lastUsedAtUtcMs)}.`}
        </span>
      </span>
      <ConfirmDialog
        trigger={<Button variant="secondary">Remove</Button>}
        title={`Remove the key ${entry.name}?`}
        description="Programs that use it stop working at once. This cannot be undone."
        confirmLabel="Remove key"
        cancelLabel="Keep key"
        onConfirm={() => onRemove(entry.id)}
      />
    </li>
  );
}

function NewKey({ onMade }: { onMade: () => void }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const make = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim() === "" || busy) return;
    setBusy(true);
    setProblem(null);
    setSecret(null);
    post(PATH, { name: name.trim() })
      .then(async (response) => {
        const made = field(response.ok ? await response.json() : null, "key");
        if (typeof made !== "string") return setProblem(response.status === 409 ? "There are too many keys. Remove one first." : "Could not make a key. Try again in a moment.");
        setSecret(made);
        setName("");
        onMade();
      })
      .catch(() => setProblem("Could not make a key. Try again in a moment."))
      .finally(() => setBusy(false));
  };
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <form onSubmit={make} aria-label="New access key" className="flex min-w-0 flex-wrap items-end gap-2">
        <TextField label="What is the key for?" value={name} maxLength={100} onValueChange={setName} className="max-w-90 flex-1" />
        <Button type="submit" disabled={busy || name.trim() === ""}>
          Make key
        </Button>
      </form>
      {problem === null ? null : <Notice tone="error">{problem}</Notice>}
      {secret === null ? null : <Made secret={secret} />}
    </div>
  );
}

type List = readonly Key[] | "loading" | "error" | "off";

/** Access keys for a program that adds music without signing in (the Modules page). */
export function AccessKeys() {
  const [list, setList] = useState<List>("loading");
  const [round, setRound] = useState(0);
  const [failed, setFailed] = useState(false);
  const reload = () => setRound((n) => n + 1);
  // Read again when the switch is saved with this open.
  const on = useStation().modules.includes("importers");
  useEffect(() => {
    const controller = new AbortController();
    sessionFetch(PATH, { credentials: "same-origin", signal: controller.signal })
      .then(async (response) => {
        // A module that is off answers "Not found".
        if (response.status === 404) return setList("off");
        const keys = field(response.status === 200 ? await response.json() : null, "keys");
        setList(Array.isArray(keys) ? keys.filter(isKey) : "error");
      })
      .catch(() => {
        if (!controller.signal.aborted) setList("error");
      });
    return () => controller.abort();
  }, [round, on]);
  const remove = (id: string) => {
    setFailed(false);
    post(`${PATH}/delete`, { id })
      .then((response) => setFailed(!response.ok))
      .catch(() => setFailed(true))
      .finally(reload);
  };
  if (list === "loading") return <Skeleton className="h-touch w-full" />;
  if (list === "off") return <p className="text-fg-muted">Turn Import on and save first.</p>;
  if (list === "error") {
    return (
      <div className="flex min-w-0 flex-wrap items-center gap-3">
        <p className="text-fg-muted">Could not load the keys.</p>
        <Button onClick={reload}>Try again</Button>
      </div>
    );
  }
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <p className="text-fg-muted">A key lets an upload program add music and playlists without signing in.</p>
      {list.length === 0 ? <p className="text-fg-muted">No keys yet.</p> : null}
      <ul className="flex min-w-0 flex-col">
        {list.map((entry) => (
          <Row key={entry.id} entry={entry} onRemove={remove} />
        ))}
      </ul>
      {failed ? <Notice tone="error">Could not remove the key. Try again in a moment.</Notice> : null}
      <NewKey onMade={reload} />
    </div>
  );
}
