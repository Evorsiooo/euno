import { useState, type FormEvent, type ReactNode } from "react";
import { bytesFromGb, gbText } from "../../../entities/storage/size";
import type { Target } from "../../../entities/storage/targets";
import { Button } from "../../../shared/ui/button";
import { ConfirmDialog, Dialog } from "../../../shared/ui/dialog";
import { TextField } from "../../../shared/ui/field";
import { Notice } from "../../../shared/ui/notice";
import { NumberField } from "../../../shared/ui/number-field";
import { SaveBar } from "../../../shared/ui/save-bar";
import { Fold } from "../../../shared/ui/fold";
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
export function AddedControls({ target, onChanged, test }: { target: Target; onChanged: () => void; /** Stands beside Remove. */ test: ReactNode }) {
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
      <Fold title="Change the public address or key" about="Leave a field empty to keep what is saved." onToggle={() => undefined}>
      <TextField label="New public address" name={`public-${target.id}`} autoComplete="off" hint="Where listeners fetch files. Leave empty to keep the current one." value={publicUrl} onChange={(e) => (writer.clear(), setPublicUrl(e.target.value))} />
      <TextField label="New access key ID" name={`key-${target.id}`} autoComplete="off" hint="Leave both key fields empty to keep the current key." value={keyId} onChange={(e) => (writer.clear(), setKeyId(e.target.value))} />
      <TextField label="New secret access key" name={`secret-${target.id}`} type="password" autoComplete="new-password" value={secret} onChange={(e) => (writer.clear(), setSecret(e.target.value))} />
      </Fold>
      <WriteNotice result={writer.result} />
      <div className="flex min-w-0 flex-wrap items-center gap-3 border-t border-line pt-3">
        {test}
        <ConfirmDialog
          trigger={<Button variant="danger" className="ml-auto">Remove</Button>}
          title={`Remove ${target.name ?? "this storage"}?`}
          description="The station forgets this storage and its key. Nothing in it is deleted."
          confirmLabel="Remove storage"
          cancelLabel="Keep it"
          onConfirm={() => void writer.write("remove", { targetId: target.id })}
        />
      </div>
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
    <p className="break-anywhere">
      In the bucket's CORS settings, allow {window.location.origin} to use GET and PUT with the headers content-type, if-none-match and range. The bucket also needs a public address.
    </p>
  );
}

function Fields({ keys, form, onChange }: { keys: readonly FieldKey[]; form: Record<FieldKey, string>; onChange: (key: FieldKey, value: string) => void }) {
  return FIELDS.filter((item) => keys.includes(item.key)).map((item) => (
    <TextField
      key={item.key}
      label={item.label}
      name={`add-${item.key}`}
      autoComplete={item.key === "secretAccessKey" ? "new-password" : "off"}
      {...(item.key === "secretAccessKey" ? { type: "password" } : {})}
      {...(item.hint === undefined ? {} : { hint: item.hint })}
      value={form[item.key]}
      onChange={(e) => onChange(item.key, e.target.value)}
    />
  ));
}

function Step({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="flex min-w-0 flex-col gap-3 border-t border-line pt-4">
      <legend className="float-left w-full font-semibold text-fg">{title}</legend>
      {children}
    </fieldset>
  );
}

/** Adding a storage, in a side panel, in the order it is done: get the bucket ready, say where it is, give its key. */
export function AddStorage({ open, onOpenChange, onAdded }: { open: boolean; onOpenChange: (open: boolean) => void; onAdded: () => void }) {
  const writer = useStorageWrite(onAdded);
  const [form, setForm] = useState(EMPTY);
  const [cap, setCap] = useState("10");
  const [missing, setMissing] = useState(false);
  const dirty = Object.values(form).some((value) => value !== "");
  // Closing the panel keeps what was typed, so leaving the page is what asks.
  useUnsavedForm(dirty);

  const change = (key: FieldKey, value: string) => {
    writer.clear();
    setForm((current) => ({ ...current, [key]: value }));
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const softCapBytes = bytesFromGb(cap);
    const incomplete = softCapBytes === null || Object.values(form).some((value) => value.trim() === "");
    setMissing(incomplete);
    if (incomplete) return;
    if (await writer.write("add", { ...form, softCapBytes })) {
      setForm(EMPTY);
      setCap("10");
      onOpenChange(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Add storage" description="Any S3-compatible storage. New uploads move to it when the ones before it are full." closeLabel="Close">
      <form onSubmit={(event) => void submit(event)} noValidate aria-label="Add storage" className="flex min-w-0 flex-col gap-4">
        <Step title="1. Get the bucket ready">
          <BucketRule />
        </Step>
        <Step title="2. Where it is">
          <Fields keys={["name", "endpointUrl", "region", "bucket", "publicUrl"]} form={form} onChange={change} />
        </Step>
        <Step title="3. Its key">
          <Fields keys={["accessKeyId", "secretAccessKey"]} form={form} onChange={change} />
        </Step>
        <Step title="4. Size">
          <NumberField label="Most it may hold (GB)" name="add-cap" range={{ min: 0 }} whole={false} checked={missing} value={cap} onChange={(e) => setCap(e.target.value)} />
        </Step>
        {missing ? <Notice tone="error">Fill in every field.</Notice> : null}
        <WriteNotice result={writer.result} />
        <Button type="submit" variant="primary" disabled={writer.busy} focusableWhenDisabled className="self-start">
          {writer.busy ? "Adding" : "Add storage"}
        </Button>
      </form>
    </Dialog>
  );
}
