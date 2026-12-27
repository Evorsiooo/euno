import { useState, type FormEvent, type ReactNode } from "react";
import { bytesFromGb, gbText } from "../../../entities/storage/size";
import { Explained, Guided, type GuidePiece } from "../../../entities/guides/guide";
import { CopyBlock } from "../../../entities/markdown/markdown";
import type { Target } from "../../../entities/storage/targets";
import { Button } from "../../../shared/ui/button";
import { ChoiceCard } from "../../../shared/ui/choice-card";
import { ConfirmDialog, Dialog } from "../../../shared/ui/dialog";
import { TextField } from "../../../shared/ui/field";
import { Notice } from "../../../shared/ui/notice";
import { NumberField } from "../../../shared/ui/number-field";
import { SaveBar } from "../../../shared/ui/save-bar";
import { Fold } from "../../../shared/ui/fold";
import { Switch } from "../../../shared/ui/toggle";
import { useUnsavedForm } from "../../../shared/ui/unsaved";
import { addedDetails, EMPTY, KEYS, WHERE, type FieldKey, type Kind } from "../model/addedDetails";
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
      {/* In its own box, so the fold draws no line between itself and the buttons under it. */}
      <div className="min-w-0">
      <Fold title="Change the public address or key" about="Leave a field empty to keep what is saved." onToggle={() => undefined}>
      <TextField label="New public address" name={`public-${target.id}`} autoComplete="off" hint="Where listeners fetch files. Leave empty to keep the current one." value={publicUrl} onChange={(e) => (writer.clear(), setPublicUrl(e.target.value))} />
      <TextField label="New access key ID" name={`key-${target.id}`} autoComplete="off" hint="Leave both key fields empty to keep the current key." value={keyId} onChange={(e) => (writer.clear(), setKeyId(e.target.value))} />
      <TextField label="New secret access key" name={`secret-${target.id}`} type="password" autoComplete="new-password" value={secret} onChange={(e) => (writer.clear(), setSecret(e.target.value))} />
      </Fold>
      </div>
      <WriteNotice result={writer.result} />
      <div className="flex min-w-0 flex-wrap items-center gap-3 pt-1">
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
  { key: "accountId", label: "Account ID", hint: "Your Cloudflare account ID. The guide shows where to copy it." },
  { key: "endpointUrl", label: "Service address", hint: "The S3 address your provider gives, starting with https://." },
  { key: "region", label: "Region", hint: "As your provider writes it." },
  { key: "bucket", label: "Bucket", hint: "The bucket's name." },
  { key: "publicUrl", label: "Public address", hint: "Where listeners fetch files, starting with https://." },
  { key: "accessKeyId", label: "Access key ID", hint: undefined },
  { key: "secretAccessKey", label: "Secret access key", hint: undefined },
] as const;

/** What has to be set at the provider, or uploads and playback fail. */
function BucketRule() {
  const rule = JSON.stringify([{ AllowedOrigins: [window.location.origin], AllowedMethods: ["GET", "PUT"], AllowedHeaders: ["content-type", "if-none-match", "range"] }]);
  return (
    <>
      <p className="break-anywhere">The bucket needs a public address and this CORS rule, which lets your station use it.</p>
      <CopyBlock text={rule} />
    </>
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

const pieces = (...parts: string[]): GuidePiece[] => parts.map((part) => ({ title: "Add storage for your music", part }));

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
  const [kind, setKind] = useState<Kind>("r2");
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
    const details = addedDetails(kind, form);
    setMissing(softCapBytes === null || details === null);
    if (softCapBytes === null || details === null) return;
    if (await writer.write("add", { ...details, softCapBytes })) {
      setForm(EMPTY);
      setCap("10");
      onOpenChange(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Add storage" description="Any S3-compatible storage. New uploads move to it when the ones before it are full." closeLabel="Close" place="wide">
      <Guided>
      <form onSubmit={(event) => void submit(event)} noValidate aria-label="Add storage" className="guide-wide flex min-w-0 flex-col gap-4">
        <Explained name="getting the bucket ready" pieces={pieces("1. Make a bucket", "2. Give it a public address", "3. Let your station use it")}>
        <Step title="1. Get the bucket ready">
          <BucketRule />
        </Step>
        </Explained>
        <Explained name="where the storage is" pieces={pieces("5. Add it to your station")}>
        <Step title="2. Where it is">
          <div role="radiogroup" aria-label="Kind of storage" className="grid min-w-0 grid-cols-1 gap-2 tablet:grid-cols-2">
            <ChoiceCard name="add-kind" title="Cloudflare R2" checked={kind === "r2"} onChange={() => (writer.clear(), setKind("r2"))} />
            <ChoiceCard name="add-kind" title="Other S3 storage" checked={kind === "s3"} onChange={() => (writer.clear(), setKind("s3"))} />
          </div>
          <Fields keys={WHERE[kind]} form={form} onChange={change} />
        </Step>
        </Explained>
        <Explained name="the key" pieces={pieces("4. Make a key")}>
        <Step title="3. Its key">
          <Fields keys={KEYS} form={form} onChange={change} />
        </Step>
        </Explained>
        <Step title="4. Size">
          <NumberField label="Most it may hold (GB)" name="add-cap" range={{ min: 0 }} whole={false} checked={missing} value={cap} onChange={(e) => setCap(e.target.value)} />
        </Step>
        {missing ? <Notice tone="error">Fill in every field. The account ID is letters and numbers.</Notice> : null}
        <WriteNotice result={writer.result} />
        <Button type="submit" variant="primary" disabled={writer.busy} focusableWhenDisabled className="self-start">
          {writer.busy ? "Adding" : "Add storage"}
        </Button>
      </form>
      </Guided>
    </Dialog>
  );
}
