import { useEffect, useRef, useState, type FormEvent } from "react";
import { useGroup } from "../../../entities/settings/useGroup";
import { Button } from "../../../shared/ui/button";
import { Skeleton } from "../../../shared/ui/loading";
import { SaveBar } from "../../../shared/ui/save-bar";
import { ErrorState } from "../../../shared/ui/states";
import { toBody, toForm, type Form } from "../../../entities/settings/fields";
import { PresetPicker } from "../../../entities/settings/preset-picker";
import type { Described, Preset } from "../../../entities/settings/useDescribed";
import { FieldBox } from "./field-box";

type Loaded = ReturnType<typeof useGroup<unknown>>;

interface FieldsProps {
  readonly group: Described;
  readonly title: string;
  readonly initial: unknown;
  readonly saver: Loaded;
}

/** Whether `a` holds every value of `b`. */
const same = (a: Form, b: Form): boolean => Object.keys(b).every((key) => a[key] === b[key]);

/** A ready-made choice, as the boxes it fills: only those the group's choices differ in, so nothing else is touched. */
interface Choice {
  readonly preset: Preset;
  readonly boxes: Form;
}

/** The choices worth offering for the fields on screen: one that changes none of them says nothing new. */
function choicesFor(group: Described): readonly Choice[] {
  const all = group.presets.map((preset) => ({ preset, form: toForm(group.fields, preset.values) }));
  const touched = Object.keys(all[0]?.form ?? {}).filter((key) => all.some(({ form }) => form[key] !== all[0]?.form[key]));
  const choices = all.map(({ preset, form }) => ({ preset, boxes: Object.fromEntries(touched.map((key) => [key, form[key] ?? ""])) }));
  const distinct = choices.filter(({ boxes }, at) => choices.findIndex((other) => same(other.boxes, boxes)) === at);
  return touched.length === 0 ? [] : distinct;
}

function Fields({ group, title, initial, saver }: FieldsProps) {
  const [form, setForm] = useState(() => toForm(group.fields, initial));
  const [baseline, setBaseline] = useState(form);
  const [bad, setBad] = useState<readonly string[]>([]);
  const sent = useRef(form);
  useEffect(() => {
    if (saver.result === "saved") setBaseline(sent.current);
  }, [saver.result]);
  const dirty = !same(form, baseline);
  const change = (name: string, value: string | boolean) => {
    saver.clearResult();
    setForm((current) => ({ ...current, [name]: value }));
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const typed = toBody(group.fields, form, initial);
    setBad(typed.bad);
    if (typed.bad.length > 0) return setUnfolded(true);
    sent.current = form;
    saver.save(typed.body);
  };
  const choices = choicesFor(group);
  // Folded until opened by hand, or by a box that could not be read.
  const [unfolded, setUnfolded] = useState(false);
  const fill = (values: unknown) => {
    saver.clearResult();
    setBad([]);
    setForm(toForm(group.fields, values));
  };
  const boxes = group.fields.map((f) => <FieldBox key={f.name} group={group.key} field={f} form={form} bad={bad.includes(f.name)} onChange={change} />);
  return (
    <form onSubmit={submit} noValidate aria-label={title} className="flex max-w-180 min-w-0 flex-col gap-3">
      {choices.length === 0 ? (
        <>
          {boxes}
          <div className="flex min-w-0 flex-wrap gap-2">
            <Button type="button" onClick={() => fill(group.defaults)}>
              {/* "Reset studio defaults to defaults" would read twice. */}
              {title.endsWith("defaults") ? "Reset to defaults" : `Reset ${title.replace(/^[A-Z](?=[a-z ])/, (first) => first.toLowerCase())} to defaults`}
            </Button>
          </div>
        </>
      ) : (
        <>
          <PresetPicker
            name={`preset-${group.key}-${title}`}
            label={`${title} choices`}
            presets={choices.map((choice) => choice.preset)}
            chosen={choices.find((choice) => same(form, choice.boxes))?.preset.id ?? null}
            onPick={(picked) => {
              saver.clearResult();
              setBad([]);
              setForm((current) => ({ ...current, ...choices.find((choice) => choice.preset.id === picked.id)?.boxes }));
            }}
          />
          <details className="min-w-0" open={unfolded} onToggle={(event) => setUnfolded(event.currentTarget.open)}>
            <summary className="min-h-touch cursor-pointer py-3 font-semibold text-fg">Change each setting</summary>
            <div className="flex min-w-0 flex-col gap-3 pt-1">{boxes}</div>
          </details>
        </>
      )}
      <SaveBar result={saver.result} dirty={dirty} saving={saver.saving} onDiscard={() => { saver.clearResult(); setBad([]); setForm(baseline); }} />
    </form>
  );
}

/** Reads one group's saved values and shows its form. */
export function GroupForm({ group, title }: { group: Described; title: string }) {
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
  return <Fields group={group} title={title} initial={load.value} saver={saver} />;
}
