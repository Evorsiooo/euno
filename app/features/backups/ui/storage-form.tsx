import { useState, type FormEvent } from "react";
import { Button } from "../../../shared/ui/button";
import { ConfirmDialog } from "../../../shared/ui/dialog";
import { TextField } from "../../../shared/ui/field";
import { Notice } from "../../../shared/ui/notice";
import { Section } from "../../../shared/ui/section";
import { useUnsavedForm } from "../../../shared/ui/unsaved";
import type { Backups } from "../model/backups";

const FIELDS = [
  { key: "endpointUrl", label: "Service address", hint: "The S3 address your provider gives, starting with https://." },
  { key: "region", label: "Region", hint: "As your provider writes it. Some use auto." },
  { key: "bucket", label: "Bucket", hint: "Keep it private, and use one that holds nothing else." },
  { key: "accessKeyId", label: "Access key ID", hint: undefined },
  { key: "secretAccessKey", label: "Secret access key", hint: undefined },
] as const;

type FieldKey = (typeof FIELDS)[number]["key"];
const EMPTY: Record<FieldKey, string> = { endpointUrl: "", region: "", bucket: "", accessKeyId: "", secretAccessKey: "" };

const WORDS = {
  ok: "Connected.",
  invalid: "Check the details. The address starts with https://, and the bucket cannot be one your songs are in.",
  unreachable: "That storage did not answer. Check the address, bucket and keys.",
  busy: "Something is already under way.",
  failed: "That did not work. Try again in a moment.",
} as const;

export function ConnectForm({ backups }: { backups: Backups }) {
  const [form, setForm] = useState(EMPTY);
  const [missing, setMissing] = useState(false);
  useUnsavedForm(Object.values(form).some((value) => value !== ""));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const incomplete = Object.values(form).some((value) => value.trim() === "");
    setMissing(incomplete);
    if (!incomplete && (await backups.act("storage", form))) setForm(EMPTY);
  };
  return (
    <Section title="Backup storage" description="Any S3-compatible storage, kept apart from the one your songs are in. It holds account details, so it must not be public.">
      <form onSubmit={(event) => void submit(event)} noValidate aria-label="Backup storage" className="flex min-w-0 flex-col gap-3">
        {FIELDS.map((item) => (
          <TextField
            key={item.key}
            label={item.label}
            name={`backup-${item.key}`}
            autoComplete={item.key === "secretAccessKey" ? "new-password" : "off"}
            {...(item.key === "secretAccessKey" ? { type: "password" } : {})}
            {...(item.hint === undefined ? {} : { hint: item.hint })}
            value={form[item.key]}
            onChange={(e) => {
              backups.clear();
              setForm((current) => ({ ...current, [item.key]: e.target.value }));
            }}
          />
        ))}
        {missing ? <Notice tone="error">Fill in every field.</Notice> : null}
        {backups.result === null || backups.result === "ok" ? null : <Notice tone="error">{WORDS[backups.result]}</Notice>}
        <Button type="submit" variant="primary" disabled={backups.busy} focusableWhenDisabled className="self-start">
          {backups.busy ? "Connecting" : "Connect"}
        </Button>
      </form>
    </Section>
  );
}

export function Connected({ backups, storage }: { backups: Backups; storage: { readonly endpointUrl: string; readonly bucket: string; readonly usable: boolean } }) {
  return (
    <Section title="Backup storage" description={`Bucket ${storage.bucket} at ${storage.endpointUrl}.`}>
      {storage.usable ? null : <Notice tone="error">The key has to be entered again: disconnect, then connect.</Notice>}
      <ConfirmDialog
        trigger={<Button variant="danger" className="self-start" disabled={backups.busy} focusableWhenDisabled>Disconnect</Button>}
        title="Disconnect the backup storage?"
        description="No more backups are made. What is already in the storage stays there."
        confirmLabel="Disconnect"
        cancelLabel="Keep it"
        onConfirm={() => void backups.act("disconnect", {})}
      />
    </Section>
  );
}
