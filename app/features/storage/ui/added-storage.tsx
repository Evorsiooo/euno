import { useState, type FormEvent } from "react";
import { bytesFromGb, gbText } from "../../../entities/storage/size";
import type { Target } from "../../../entities/storage/targets";
import { Button } from "../../../shared/ui/button";
import { ConfirmDialog } from "../../../shared/ui/dialog";
import { TextField } from "../../../shared/ui/field";
import { Notice } from "../../../shared/ui/notice";
import { NumberField } from "../../../shared/ui/number-field";
import { SaveBar } from "../../../shared/ui/save-bar";
import { Section } from "../../../shared/ui/section";
import { Switch } from "../../../shared/ui/toggle";
import { useUnsavedForm } from "../../../shared/ui/unsaved";
import { useStorageWrite, type WriteResult } from "../model/useStorageWrite";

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
export function AddedControls({ target, onChanged }: { target: Target; onChanged: () => void }) {
  const writer = useStorageWrite(onChanged);
  const [cap, setCap] = useState(() => gbText(target.softCapBytes));
  const [on, setOn] = useState(target.enabled);
  const [keyId, setKeyId] = useState("");
  const [secret, setSecret] = useState("");
  const [publicUrl, setPublicUrl] = useState("");
  const [bad, setBad] = useState(false);
  const dirty = cap !== gbText(target.softCapBytes) || on !== target.enabled || keyId !== "" || secret !== "" || publicUrl !== "";

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const softCapBytes = bytesFromGb(cap);
    setBad(softCapBytes === null);
    if (softCapBytes === null) return;
    const key = keyId === "" && secret === "" ? {} : { accessKeyId: keyId, secretAccessKey: secret };
    const address = publicUrl === "" ? {} : { publicUrl };
    if (await writer.write("change", { targetId: target.id, softCapBytes, enabled: on, ...address, ...key })) {
      setPublicUrl("");
      setKeyId("");
      setSecret("");
    }
  };
  return (
    <form onSubmit={(event) => void submit(event)} noValidate aria-label={`Settings for ${target.name ?? ""}`} className="flex min-w-0 flex-col gap-3">
      <Switch label="Take new uploads" checked={on} onCheckedChange={(next) => (writer.clear(), setOn(next))} />
      <NumberField label="Stop uploading at (GB)" name={`cap-${target.id}`} range={{ min: 0 }} whole={false} checked={bad} value={cap} onChange={(e) => (writer.clear(), setCap(e.target.value))} />
      <TextField label="New public address" name={`public-${target.id}`} autoComplete="off" hint="Where listeners fetch files. Leave empty to keep the current one." value={publicUrl} onChange={(e) => (writer.clear(), setPublicUrl(e.target.value))} />
      <TextField label="New access key ID" name={`key-${target.id}`} autoComplete="off" hint="Leave both key fields empty to keep the current key." value={keyId} onChange={(e) => (writer.clear(), setKeyId(e.target.value))} />
      <TextField label="New secret access key" name={`secret-${target.id}`} type="password" autoComplete="new-password" value={secret} onChange={(e) => (writer.clear(), setSecret(e.target.value))} />
      <WriteNotice result={writer.result} />
      <ConfirmDialog
        trigger={<Button variant="danger" className="self-start">Remove</Button>}
        title={`Remove ${target.name ?? "this storage"}?`}
        description="The station forgets this storage and its key. Nothing in it is deleted."
        confirmLabel="Remove storage"
        cancelLabel="Keep it"
        onConfirm={() => void writer.write("remove", { targetId: target.id })}
      />
      <SaveBar
        result={null}
        dirty={dirty}
        saving={writer.busy}
        onDiscard={() => {
          writer.clear();
          setBad(false);
          setCap(gbText(target.softCapBytes));
          setOn(target.enabled);
          setKeyId("");
          setSecret("");
          setPublicUrl("");
        }}
      />
    </form>
  );
}

const FIELDS = [
  { key: "name", label: "Name", hint: "Only shown here." },
  { key: "endpointUrl", label: "Service address", hint: "The S3 address your provider gives, starting with https://. Cloudflare R2: https://<account ID>.r2.cloudflarestorage.com" },
  { key: "region", label: "Region", hint: "As your provider writes it. Cloudflare R2 uses auto." },
  { key: "bucket", label: "Bucket", hint: undefined },
  { key: "publicUrl", label: "Public address", hint: "Where listeners fetch files, starting with https://." },
  { key: "accessKeyId", label: "Access key ID", hint: undefined },
  { key: "secretAccessKey", label: "Secret access key", hint: undefined },
] as const;

type FieldKey = (typeof FIELDS)[number]["key"];
const EMPTY: Record<FieldKey, string> = { name: "", endpointUrl: "", region: "", bucket: "", publicUrl: "", accessKeyId: "", secretAccessKey: "" };

/** What has to be set at the provider, or uploads and playback fail. */
function BucketRule() {
  return (
    <p className="text-caption break-anywhere text-fg-muted">
      First, in the bucket's CORS settings, allow {window.location.origin} to use GET and PUT with the headers content-type, if-none-match and range. The bucket also needs a public address.
    </p>
  );
}

export function AddStorage({ onAdded }: { onAdded: () => void }) {
  const writer = useStorageWrite(onAdded);
  const [form, setForm] = useState(EMPTY);
  const [cap, setCap] = useState("10");
  const [missing, setMissing] = useState(false);
  const dirty = Object.values(form).some((value) => value !== "");
  useUnsavedForm(dirty);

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
        <BucketRule />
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
        <NumberField label="Most it may hold (GB)" name="add-cap" range={{ min: 0 }} whole={false} checked={missing} value={cap} onChange={(e) => setCap(e.target.value)} />
        {missing ? <Notice tone="error">Fill in every field.</Notice> : null}
        <WriteNotice result={writer.result} />
        <Button type="submit" disabled={writer.busy} focusableWhenDisabled className="self-start">
          {writer.busy ? "Adding" : "Add storage"}
        </Button>
      </form>
    </Section>
  );
}
