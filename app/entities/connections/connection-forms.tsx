import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "../../shared/ui/button";
import { Explained, useGuideOpen, type GuidePiece } from "../guides/guide";
import { ConfirmDialog } from "../../shared/ui/dialog";
import { TextField } from "../../shared/ui/field";
import { Fold } from "../../shared/ui/fold";
import { LoadingRows } from "../../shared/ui/loading";
import { Notice } from "../../shared/ui/notice";
import { PasswordDialog } from "../../shared/ui/password-dialog";
import { SaveBar } from "../../shared/ui/save-bar";
import { ErrorState } from "../../shared/ui/states";
import { useConnections, useConnectionWrite, type Connection, type ConnectionField, type ConnectionResult } from "./useConnections";

const WORDS: Record<Exclude<ConnectionResult, null>, string> = {
  saved: "Saved.",
  invalid: "Check the details and try again. Addresses start with https:// and must be public.",
  password: "Check your Euno password and try again.",
  failed: "Could not save. Try again.",
};

const barResult = (result: ConnectionResult) => (result === null || result === "saved" || result === "invalid" ? result : "failed");

const typedFrom = (connection: Connection): Record<string, string> => Object.fromEntries(connection.fields.map((field) => [field.name, field.value]));

const hintOf = (field: ConnectionField): string | undefined => {
  if (field.secret && field.set) return "Saved. Leave empty to keep it.";
  return field.hint ?? (field.optional ? "Optional." : undefined);
};

function Fields({ connection, fieldGuides = {}, onChanged }: { connection: Connection; /** The piece of the setup guide about one field, by its name. */ fieldGuides?: Readonly<Record<string, GuidePiece>>; onChanged: () => void }) {
  const writer = useConnectionWrite(onChanged);
  const [typed, setTyped] = useState(() => typedFrom(connection));
  const [saved, setSaved] = useState(typed);
  const [asking, setAsking] = useState<null | "save" | "remove">(null);
  // A popup closing after a save keeps what the save came to; one that is cancelled drops it.
  const done = useRef(false);
  const dirty = connection.fields.some((field) => typed[field.name] !== saved[field.name]);
  // Does the change, with the password where the service decides who gets in. Says what to show when it did not work.
  const run = async (action: "save" | "remove", password?: string): Promise<string | null> => {
    const proof = password === undefined ? {} : { currentPassword: password };
    const values = action === "save" ? { values: typed } : {};
    const outcome = await writer.write(action, { id: connection.id, ...values, ...proof });
    if (outcome !== "saved") return WORDS[outcome];
    // What was typed is now what is saved, and a secret is never shown again.
    const kept = Object.fromEntries(connection.fields.map((field) => [field.name, action === "remove" || field.secret ? "" : (typed[field.name] ?? "")]));
    if (action === "remove") writer.clear();
    done.current = true;
    setTyped(kept);
    setSaved(kept);
    return null;
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (connection.sensitive) {
      done.current = false;
      setAsking("save");
    }
    else void run("save");
  };
  return (
    <form onSubmit={submit} noValidate aria-label={connection.title} className="flex min-w-0 flex-col gap-3">
      {connection.readable ? null : <Notice tone="error">The keys have to be entered again.</Notice>}
      {connection.fields.map((field) => {
        const hint = hintOf(field);
        const box = (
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
        const piece = fieldGuides[field.name];
        return piece === undefined ? (
          box
        ) : (
          <Explained key={field.name} name={field.label} pieces={[piece]}>
            {box}
          </Explained>
        );
      })}
      {writer.result === null || writer.result === "saved" || asking !== null ? null : <Notice tone="error">{WORDS[writer.result]}</Notice>}
      {!connection.configured ? null : connection.sensitive ? (
        <Button variant="danger" className="self-start" onClick={() => setAsking("remove")}>
          Remove
        </Button>
      ) : (
        <ConfirmDialog
          trigger={<Button variant="danger" className="self-start">Remove</Button>}
          title={`Remove ${connection.title}?`}
          description="Its details are deleted here."
          confirmLabel="Remove it"
          cancelLabel="Keep it"
          onConfirm={() => void run("remove")}
        />
      )}
      <PasswordDialog
        open={asking !== null}
        onOpenChange={(open) => {
          if (open) return;
          setAsking(null);
          if (!done.current) writer.clear();
          done.current = false;
        }}
        title={asking === "remove" ? `Remove ${connection.title}?` : `Save ${connection.title}?`}
        description={asking === "remove" ? "Its details are deleted here." : "This decides who gets in. Only an account made on this site can change it."}
        confirmLabel={asking === "remove" ? "Remove it" : "Save"}
        tone={asking === "remove" ? "danger" : "primary"}
        onConfirm={(password) => run(asking ?? "save", password)}
      />
      <SaveBar result={barResult(writer.result)} dirty={dirty} saving={writer.busy} onDiscard={() => { writer.clear(); setTyped(saved); }} />
    </form>
  );
}

function Block({ connection, guide, fieldGuides, unfolded, onChanged }: { connection: Connection; guide: GuidePiece | undefined; fieldGuides?: Readonly<Record<string, GuidePiece>>; unfolded: boolean; onChanged: () => void }) {
  const [opened, setOpened] = useState(false);
  const [expanded, setExpanded] = useState(false);
  // Turning the guide on opens what it explains, or the button would seem to do nothing.
  const guiding = useGuideOpen() && guide !== undefined;
  useEffect(() => {
    if (!guiding) return;
    setExpanded(true);
    setOpened(true);
  }, [guiding]);
  const state = !connection.configured ? "Not set up" : connection.readable ? "Set up" : "Enter the keys again";
  if (unfolded) return <Fields connection={connection} fieldGuides={fieldGuides} onChanged={onChanged} />;
  return (
    <Fold title={connection.title} state={state} about={connection.about} open={expanded} onToggle={(open) => { setExpanded(open); if (open) setOpened(true); }}>
      {!opened ? null : guide === undefined ? (
        <Fields connection={connection} fieldGuides={fieldGuides} onChanged={onChanged} />
      ) : (
        <Explained name={connection.title} pieces={[guide]}>
          <Fields connection={connection} fieldGuides={fieldGuides} onChanged={onChanged} />
        </Explained>
      )}
    </Fold>
  );
}

/** The outside services of one page, each folded under its name. `onChanged` lets the page read again what depends on them. */
export function ConnectionForms({ ids, guides = {}, fieldGuides, unfolded = false, onChanged }: { ids: readonly string[]; /** The piece of the setup guide about a service, by its id. */ guides?: Readonly<Record<string, GuidePiece>>; /** The same, about one field, by its name. */ fieldGuides?: Readonly<Record<string, GuidePiece>>; /** Show the fields at once, where the page is about this one service. */ unfolded?: boolean; onChanged?: () => void }) {
  const { load, reload } = useConnections();
  if (load.status === "loading") {
    return (
      <LoadingRows label="Loading services" rows={1} />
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
    <div className={unfolded ? "flex min-w-0 flex-col" : "card-columns"}>
      {load.connections
        .filter((connection) => ids.includes(connection.id))
        .map((connection) => (
          <div key={connection.id} className={unfolded ? "min-w-0" : "card-cell min-w-0 rounded-surface border border-line bg-surface px-3"}>
            <Block connection={connection} guide={guides[connection.id]} fieldGuides={fieldGuides} unfolded={unfolded} onChanged={changed} />
          </div>
        ))}
    </div>
  );
}
