import { useEffect, useRef, useState, type FormEvent } from "react";
import { useGroup } from "../../../entities/settings/useGroup";
import { Button } from "../../../shared/ui/button";
import { Skeleton } from "../../../shared/ui/loading";
import { ResultNotice } from "../../../shared/ui/result-notice";
import { SaveBar } from "../../../shared/ui/save-bar";
import { ErrorState } from "../../../shared/ui/states";
import { toBody, toForm, type Form } from "../model/fields";
import type { Described } from "../model/useDescribed";
import { FieldBox } from "./field-box";

type Loaded = ReturnType<typeof useGroup<unknown>>;

interface FieldsProps {
  readonly group: Described;
  readonly title: string;
  readonly initial: unknown;
  readonly saver: Loaded;
  readonly onDirty: (dirty: boolean) => void;
}

const same = (a: Form, b: Form): boolean => Object.keys(b).every((key) => a[key] === b[key]);

function Fields({ group, title, initial, saver, onDirty }: FieldsProps) {
  const [form, setForm] = useState(() => toForm(group.fields, initial));
  const [baseline, setBaseline] = useState(form);
  const [bad, setBad] = useState<readonly string[]>([]);
  const sent = useRef(form);
  useEffect(() => {
    if (saver.result === "saved") setBaseline(sent.current);
  }, [saver.result]);
  const dirty = !same(form, baseline);
  useEffect(() => onDirty(dirty), [dirty, onDirty]);
  const change = (name: string, value: string | boolean) => {
    saver.clearResult();
    setForm((current) => ({ ...current, [name]: value }));
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const typed = toBody(group.fields, form, initial);
    setBad(typed.bad);
    if (typed.bad.length > 0) return;
    sent.current = form;
    saver.save(typed.body);
  };
  return (
    <form onSubmit={submit} noValidate aria-label={title} className="flex max-w-180 min-w-0 flex-col gap-3">
      {group.fields.map((f) => (
        <FieldBox key={f.name} group={group.key} field={f} form={form} bad={bad.includes(f.name)} onChange={change} />
      ))}
      <ResultNotice result={saver.result} />
      <div className="flex min-w-0 flex-wrap gap-2">
        <Button
          type="button"
          onClick={() => {
            saver.clearResult();
            setBad([]);
            setForm(toForm(group.fields, group.defaults));
          }}
        >
          {/* "Reset studio defaults to defaults" would read twice. */}
          {title.endsWith("defaults") ? "Reset to defaults" : `Reset ${title.replace(/^[A-Z](?=[a-z ])/, (first) => first.toLowerCase())} to defaults`}
        </Button>
      </div>
      <SaveBar dirty={dirty} saving={saver.saving} onDiscard={() => { saver.clearResult(); setBad([]); setForm(baseline); }} />
    </form>
  );
}

/** Reads one group's saved values and shows its form. */
export function GroupForm({ group, title, onDirty }: { group: Described; title: string; onDirty: (dirty: boolean) => void }) {
  const saver = useGroup<unknown>(group.key, (settings) => settings);
  const { load, reload } = saver;
  if (load.status === "loading") {
    return (
      <div role="status" aria-label={`Loading ${title.toLowerCase()} settings`} className="flex max-w-180 flex-col gap-2">
        <Skeleton className="h-touch" />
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
  return <Fields group={group} title={title} initial={load.value} saver={saver} onDirty={onDirty} />;
}
