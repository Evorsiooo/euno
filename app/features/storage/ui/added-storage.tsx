import { useEffect, useState, type FormEvent } from "react";
import { bytesFromGb, gbText } from "../../../entities/storage/size";
import type { Target } from "../../../entities/storage/targets";
import { Button } from "../../../shared/ui/button";
import { ConfirmDialog } from "../../../shared/ui/dialog";
import { TextField } from "../../../shared/ui/field";
import { Notice } from "../../../shared/ui/notice";
import { Section } from "../../../shared/ui/section";
import { Switch } from "../../../shared/ui/toggle";
import { useStorageWrite, type WriteResult } from "../model/useStorageWrite";

type Dirty = (key: string, dirty: boolean) => void;

const WORDS: Record<Exclude<WriteResult, null>, string> = {
  saved: "Saved.",
  invalid: "Check the details and try again. Addresses start with https://.",
  failed: "Could not save. Try again.",
  limit: "No more storage can be added.",
  in_use: "Files are still stored there, so it cannot be removed. You can turn off new uploads instead.",
};

function WriteNotice({ result }: { result: WriteResult }) {
  return result === null ? null : <Notice tone={result === "saved" ? "synced" : "error"}>{WORDS[result]}</Notice>;
}

/** The cap, the upload switch, a new key and removal for one added storage. */
export function AddedControls({ target, onChanged, onDirty }: { target: Target; onChanged: () => void; onDirty: Dirty }) {
  const writer = useStorageWrite(onChanged);
  const [cap, setCap] = useState(() => gbText(target.softCapBytes));
  const [on, setOn] = useState(target.enabled);
  const [keyId, setKeyId] = useState("");
  const [secret, setSecret] = useState("");
  const [bad, setBad] = useState(false);
  const dirty = cap !== gbText(target.softCapBytes) || on !== target.enabled || keyId !== "" || secret !== "";
  useEffect(() => onDirty(target.id, dirty), [dirty, onDirty, target.id]);
  useEffect(() => () => onDirty(target.id, false), [onDirty, target.id]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const softCapBytes = bytesFromGb(cap);
    setBad(softCapBytes === null);
    if (softCapBytes === null) return;
    const key = keyId === "" && secret === "" ? {} : { accessKeyId: keyId, secretAccessKey: secret };
    if (await writer.write("change", { targetId: target.id, softCapBytes, enabled: on, ...key })) {
      setKeyId("");
      setSecret("");
    }
  };
  return (
    <form onSubmit={(event) => void submit(event)} noValidate aria-label={`Settings for ${target.name ?? ""}`} className="flex min-w-0 flex-col gap-3">
      <Switch label="Take new uploads" checked={on} onCheckedChange={(next) => (writer.clear(), setOn(next))} />
      <TextField label="Stop uploading at (GB)" name={`cap-${target.id}`} inputMode="decimal" value={cap} onChange={(e) => (writer.clear(), setCap(e.target.value))} {...(bad ? { error: "Enter a number from 0." } : {})} />
      <TextField label="New access key ID" name={`key-${target.id}`} autoComplete="off" hint="Leave both key fields empty to keep the current key." value={keyId} onChange={(e) => (writer.clear(), setKeyId(e.target.value))} />
      <TextField label="New secret access key" name={`secret-${target.id}`} type="password" autoComplete="new-password" value={secret} onChange={(e) => (writer.clear(), setSecret(e.target.value))} />
      <WriteNotice result={writer.result} />
      <div className="flex flex-wrap gap-3">
        <Button type="submit" variant="primary" disabled={writer.busy || !dirty} focusableWhenDisabled>
          {writer.busy ? "Saving" : "Save changes"}
        </Button>
        <ConfirmDialog
          trigger={<Button variant="danger">Remove</Button>}
          title={`Remove ${target.name ?? "this storage"}?`}
          description="The station forgets this storage and its key. Nothing in it is deleted."
          confirmLabel="Remove storage"
          cancelLabel="Keep it"
          onConfirm={() => void writer.write("remove", { targetId: target.id })}
        />
      </div>
    </form>
  );
}

const FIELDS = [
  { key: "name", label: "Name", hint: "Only shown here." },
  { key: "endpointUrl", label: "Service address", hint: "The S3 address your provider gives, starting with https://." },
  { key: "region", label: "Region", hint: "As your provider writes it. Some use auto." },
  { key: "bucket", label: "Bucket", hint: undefined },
  { key: "publicUrl", label: "Public address", hint: "Where listeners fetch files, starting with https://. The bucket must also allow uploads from this site." },
  { key: "accessKeyId", label: "Access key ID", hint: undefined },
  { key: "secretAccessKey", label: "Secret access key", hint: undefined },
] as const;

type FieldKey = (typeof FIELDS)[number]["key"];
const EMPTY: Record<FieldKey, string> = { name: "", endpointUrl: "", region: "", bucket: "", publicUrl: "", accessKeyId: "", secretAccessKey: "" };

export function AddStorage({ onAdded, onDirty }: { onAdded: () => void; onDirty: Dirty }) {
  const writer = useStorageWrite(onAdded);
  const [form, setForm] = useState(EMPTY);
  const [cap, setCap] = useState("10");
  const [missing, setMissing] = useState(false);
  const dirty = Object.values(form).some((value) => value !== "");
  useEffect(() => onDirty("add", dirty), [dirty, onDirty]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const softCapBytes = bytesFromGb(cap);
    const incomplete = softCapBytes === null || Object.values(form).some((value) => value.trim() === "");
    setMissing(incomplete);
    if (incomplete) return;
    if (await writer.write("add", { ...form, softCapBytes })) {
      setForm(EMPTY);
      setCap("10");
    }
  };
  return (
    <Section title="Add storage" description="Any S3-compatible storage. New uploads move to it when the ones before it are full.">
      <form onSubmit={(event) => void submit(event)} noValidate aria-label="Add storage" className="flex min-w-0 flex-col gap-3">
        {FIELDS.map((item) => (
          <TextField
            key={item.key}
            label={item.label}
            name={`add-${item.key}`}
            autoComplete={item.key === "secretAccessKey" ? "new-password" : "off"}
            {...(item.key === "secretAccessKey" ? { type: "password" } : {})}
            {...(item.hint === undefined ? {} : { hint: item.hint })}
            value={form[item.key]}
            onChange={(e) => {
              writer.clear();
              setForm((current) => ({ ...current, [item.key]: e.target.value }));
            }}
          />
        ))}
        <TextField label="Most it may hold (GB)" name="add-cap" inputMode="decimal" value={cap} onChange={(e) => setCap(e.target.value)} />
        {missing ? <Notice tone="error">Fill in every field.</Notice> : null}
        <WriteNotice result={writer.result} />
        <Button type="submit" disabled={writer.busy} focusableWhenDisabled className="self-start">
          {writer.busy ? "Adding" : "Add storage"}
        </Button>
      </form>
    </Section>
  );
}
