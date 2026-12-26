import { useState, type FormEvent } from "react";
import { Button } from "../../shared/ui/button";
import { ConfirmDialog } from "../../shared/ui/dialog";
import { TextField } from "../../shared/ui/field";
import { Skeleton } from "../../shared/ui/loading";
import { Notice } from "../../shared/ui/notice";
import { SaveBar } from "../../shared/ui/save-bar";
import { ErrorState } from "../../shared/ui/states";
import { useConnections, useConnectionWrite, type Connection, type ConnectionField, type ConnectionResult } from "./useConnections";

const WORDS: Record<Exclude<ConnectionResult, null>, string> = {
  saved: "Saved.",
  invalid: "Check the details and try again. Addresses start with https:// and must be public.",
  password: "Check your password and try again.",
  failed: "Could not save. Try again.",
};

const barResult = (result: ConnectionResult) => (result === null || result === "saved" || result === "invalid" ? result : "failed");

const typedFrom = (connection: Connection): Record<string, string> => Object.fromEntries(connection.fields.map((field) => [field.name, field.value]));

const hintOf = (field: ConnectionField): string | undefined => {
  if (field.secret && field.set) return "Saved. Leave empty to keep it.";
  return field.hint ?? (field.optional ? "Optional." : undefined);
};

function Fields({ connection, onChanged }: { connection: Connection; onChanged: () => void }) {
  const writer = useConnectionWrite(onChanged);
  const [typed, setTyped] = useState(() => typedFrom(connection));
  const [saved, setSaved] = useState(typed);
  const [password, setPassword] = useState("");
  const dirty = connection.fields.some((field) => typed[field.name] !== saved[field.name]);
  const proof = connection.sensitive ? { currentPassword: password } : {};
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!(await writer.write("save", { id: connection.id, values: typed, ...proof }))) return;
    // Secrets are not kept on the screen once saved.
    const kept = Object.fromEntries(connection.fields.map((field) => [field.name, field.secret ? "" : (typed[field.name] ?? "")]));
    setTyped(kept);
    setSaved(kept);
    setPassword("");
  };
  const remove = async () => {
    if (!(await writer.write("remove", { id: connection.id, ...proof }))) return;
    const empty = Object.fromEntries(connection.fields.map((field) => [field.name, ""]));
    writer.clear();
    setTyped(empty);
    setSaved(empty);
    setPassword("");
  };
  return (
    <form onSubmit={(event) => void submit(event)} noValidate aria-label={connection.title} className="flex min-w-0 flex-col gap-3">
      {connection.readable ? null : <Notice tone="error">The keys have to be entered again.</Notice>}
      {connection.fields.map((field) => {
        const hint = hintOf(field);
        return (
          <TextField
            key={field.name}
            label={field.label}
            name={field.name}
            autoComplete={field.secret ? "new-password" : "off"}
            {...(field.secret ? { type: "password" } : {})}
            {...(hint === undefined ? {} : { hint })}
            value={typed[field.name] ?? ""}
            onChange={(e) => (writer.clear(), setTyped((current) => ({ ...current, [field.name]: e.target.value })))}
          />
        );
      })}
      {connection.sensitive ? <TextField label="Your password" name={`password-${connection.id}`} type="password" autoComplete="current-password" hint="Asked again, because this decides who gets in. Only an account made on this site can change it." value={password} onChange={(e) => (writer.clear(), setPassword(e.target.value))} /> : null}
      {writer.result === null || writer.result === "saved" ? null : <Notice tone="error">{WORDS[writer.result]}</Notice>}
      {connection.configured ? (
        <ConfirmDialog
          trigger={<Button variant="danger" className="self-start">Remove</Button>}
          title={`Remove ${connection.title}?`}
          description={connection.sensitive ? "Its details are deleted here. Type your password on the form first." : "Its details are deleted here."}
          confirmLabel="Remove it"
          cancelLabel="Keep it"
          onConfirm={() => void remove()}
        />
      ) : null}
      <SaveBar result={barResult(writer.result)} dirty={dirty} saving={writer.busy} onDiscard={() => { writer.clear(); setTyped(saved); setPassword(""); }} />
    </form>
  );
}

function Block({ connection, onChanged }: { connection: Connection; onChanged: () => void }) {
  const [opened, setOpened] = useState(false);
  const state = !connection.configured ? "Not set up" : connection.readable ? "Set up" : "Enter the keys again";
  return (
    <details className="min-w-0 border-b border-line" onToggle={(event) => { if (event.currentTarget.open) setOpened(true); }}>
      <summary className="min-h-touch cursor-pointer py-3 break-anywhere">
        <span className="font-semibold text-fg">{connection.title}</span>
        <span className="text-caption text-fg-muted">{` · ${state}`}</span>
        <span className="block text-caption text-fg-muted">{connection.about}</span>
      </summary>
      {opened ? (
        <div className="min-w-0 pb-5">
          <Fields connection={connection} onChanged={onChanged} />
        </div>
      ) : null}
    </details>
  );
}

/** The outside services of one page, each folded under its name. `onChanged` lets the page read again what depends on them. */
export function ConnectionForms({ ids, onChanged }: { ids: readonly string[]; onChanged?: () => void }) {
  const { load, reload } = useConnections();
  if (load.status === "loading") {
    return (
      <div role="status" aria-label="Loading services" className="flex min-w-0 flex-col gap-2">
        <Skeleton className="h-touch" />
      </div>
    );
  }
  if (load.status === "error") {
    return (
      <ErrorState title="Could not load these settings" action={<Button onClick={reload}>Try again</Button>}>
        Check your connection and try again.
      </ErrorState>
    );
  }
  const changed = () => {
    reload();
    onChanged?.();
  };
  return (
    <div className="flex min-w-0 flex-col border-t border-line">
      {load.connections
        .filter((connection) => ids.includes(connection.id))
        .map((connection) => (
          <Block key={connection.id} connection={connection} onChanged={changed} />
        ))}
    </div>
  );
}
