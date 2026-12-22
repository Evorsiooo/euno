import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Button } from "../../../shared/ui/button";
import { TextField } from "../../../shared/ui/field";
import { Skeleton } from "../../../shared/ui/loading";
import { ResultNotice } from "../../../shared/ui/result-notice";
import { Section } from "../../../shared/ui/section";
import { ErrorState } from "../../../shared/ui/states";
import { Switch } from "../../../shared/ui/toggle";
import { TopBar } from "../../../shared/ui/top-bar";
import { useUnsaved } from "../../../shared/ui/use-unsaved";
import { bodyOf, idOf, sameDraft, type Draft, type Problems, type Switches, type Usage } from "../model/limits";
import { useLimits } from "../model/useLimits";
import { PlanSection } from "./plan-section";
import { StorageSection } from "./storage-section";
import { UsageRow } from "./usage-row";

type Limits = ReturnType<typeof useLimits>;

function MasterSwitches({ switches, problem, onChange }: { switches: Switches; problem: string | undefined; onChange: (next: Switches) => void }) {
  return (
    <Section title="How limits work" description="Uploads and live voice stop at their limit. Live voice can also move to a backup provider before that. The other numbers only warn for now. The music, signing in and health checks are never stopped.">
      <Switch label="Use limits" checked={switches.limitsEnabled} onCheckedChange={(limitsEnabled) => onChange({ ...switches, limitsEnabled })} />
      <Switch label="Skip extra work and use backup voice when usage is high" checked={switches.protectionEnabled} onCheckedChange={(protectionEnabled) => onChange({ ...switches, protectionEnabled })} />
      <TextField label="Check usage again after (seconds)" name="usage-cache" inputMode="numeric" value={switches.cacheSeconds} onChange={(e) => onChange({ ...switches, cacheSeconds: e.target.value })} />
      <TextField label="Write counts every (seconds)" name="usage-flush" inputMode="numeric" value={switches.flushIntervalSeconds} onChange={(e) => onChange({ ...switches, flushIntervalSeconds: e.target.value })} {...(problem === undefined ? {} : { error: problem })} />
    </Section>
  );
}

function Form({ usage, limits, onDirty }: { usage: Usage; limits: Limits; onDirty: (dirty: boolean) => void }) {
  const [draft, setDraft] = useState<Draft>(usage.draft);
  const [saved, setSaved] = useState<Draft>(usage.draft);
  const [problems, setProblems] = useState<Problems>({});
  const dirty = !sameDraft(draft, saved);
  useEffect(() => onDirty(dirty), [dirty, onDirty]);
  const change = (next: Draft) => {
    limits.clearResult();
    setDraft(next);
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const sent = draft;
    const typed = bodyOf(usage.rows, sent, saved);
    setProblems(typed.problems);
    if (Object.keys(typed.problems).length > 0) return;
    if ((await limits.save(typed.body)) === "saved") setSaved(sent);
  };
  return (
    <form onSubmit={(event) => void submit(event)} noValidate aria-label="Limits and usage" className="flex min-w-0 flex-col">
      <Section title="Usage" description="Counted by Euno, so your provider's own figures may differ. Use whole numbers. An empty box means no limit.">
        {usage.rows.length === 0 ? <p className="text-fg-muted">Nothing is counted on this setup.</p> : null}
        {usage.rows.map((row) => {
          const id = idOf(row);
          const boxes = draft.rows[id];
          return boxes === undefined ? null : <UsageRow key={id} row={row} boxes={boxes} problem={problems[id]} onChange={(next) => change({ ...draft, rows: { ...draft.rows, [id]: next } })} />;
        })}
      </Section>
      <MasterSwitches switches={draft.switches} problem={problems["switches"]} onChange={(switches) => change({ ...draft, switches })} />
      <ResultNotice result={limits.result} />
      <Button type="submit" variant="primary" disabled={limits.busy || !dirty} focusableWhenDisabled className="mt-4 self-start">
        {limits.busy ? "Saving" : "Save changes"}
      </Button>
    </form>
  );
}

/** The Admin "Limits and usage" settings page (ux-spec 6.7). */
export function LimitsScreen() {
  const limits = useLimits();
  const { setDirty, question } = useUnsaved();
  const report = useCallback((dirty: boolean) => setDirty("limits", dirty), [setDirty]);
  const { load, reload } = limits;
  return (
    <>
      <TopBar title="Limits and usage" />
      <div className="min-w-0 p-3 tablet:p-6">
        {load.status === "loading" ? (
          <div role="status" aria-label="Loading limits and usage" className="flex max-w-180 flex-col gap-2">
            <Skeleton className="h-touch" />
            <Skeleton className="h-touch" />
            <Skeleton className="h-touch" />
          </div>
        ) : load.status === "error" ? (
          <ErrorState title="Could not load limits and usage" action={<Button onClick={reload}>Try again</Button>}>
            Check your connection and try again.
          </ErrorState>
        ) : (
          <div className="flex max-w-180 min-w-0 flex-col">
            <PlanSection presets={load.value.presets} busy={limits.busy} onApply={(id) => void limits.applyPreset(id)} />
            <StorageSection />
            {/* A fresh read (after a plan is applied) starts the form again from the new numbers. */}
            <Form key={load.round} usage={load.value} limits={limits} onDirty={report} />
          </div>
        )}
      </div>
      {question}
    </>
  );
}
