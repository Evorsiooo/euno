import { Explained, Guided } from "../../../entities/guides/guide";
import { useState, type FormEvent, type ReactNode } from "react";
import { Button } from "../../../shared/ui/button";
import { NumberField } from "../../../shared/ui/number-field";
import { ResetDefaults } from "../../../shared/ui/reset-defaults";
import { LoadingRows } from "../../../shared/ui/loading";
import { SaveBar } from "../../../shared/ui/save-bar";
import { Section } from "../../../shared/ui/section";
import { ErrorState, EmptyState } from "../../../shared/ui/states";
import { Switch } from "../../../shared/ui/toggle";
import { TopBar } from "../../../shared/ui/top-bar";
import { bodyOf, idOf, sameDraft, type Draft, type Problems, type Ranges, type Switches, type Usage } from "../model/limits";
import { useLimits } from "../model/useLimits";
import { PlanSection } from "./plan-section";
import { StorageSection } from "./storage-section";
import { UsageRow } from "./usage-row";

type Limits = ReturnType<typeof useLimits>;

function MasterSwitches({ switches, shipped, ranges, tried, onChange }: { switches: Switches; shipped: Switches | null; ranges: Ranges; tried: boolean; onChange: (next: Switches) => void }) {
  return (
    <Section title="How limits work" description="Uploads and live voice stop at their limit. Live voice can also move to a backup provider before that. The other numbers only warn for now. The music, signing in and health checks are never stopped.">
      <Switch label="Use limits" checked={switches.limitsEnabled} onCheckedChange={(limitsEnabled) => onChange({ ...switches, limitsEnabled })} />
      <Switch label="Skip extra work and use backup voice when usage is high" checked={switches.protectionEnabled} onCheckedChange={(protectionEnabled) => onChange({ ...switches, protectionEnabled })} />
      <NumberField label="Check usage again after (seconds)" name="usage-cache" range={ranges.cacheSeconds} checked={tried} value={switches.cacheSeconds} onChange={(e) => onChange({ ...switches, cacheSeconds: e.target.value })} />
      <NumberField label="Write counts every (seconds)" name="usage-flush" range={ranges.flushIntervalSeconds} checked={tried} value={switches.flushIntervalSeconds} onChange={(e) => onChange({ ...switches, flushIntervalSeconds: e.target.value })} />
      {shipped === null ? null : <ResetDefaults page="how limits work" onReset={() => onChange(shipped)} />}
    </Section>
  );
}

const USAGE_PARTS = [
  ["Live voice use", "voice"],
  ["Stored files and file operations", "storage"],
  ["Database, requests and other", "other"],
] as const;

const partOf = (metric: string): string => (metric.startsWith("voice.") ? "voice" : metric.startsWith("storage.") ? "storage" : "other");

function Form({ usage, limits, children }: { usage: Usage; limits: Limits; /** What stands beside the switches. */ children: ReactNode }) {
  const [draft, setDraft] = useState<Draft>(usage.draft);
  const [saved, setSaved] = useState<Draft>(usage.draft);
  const [problems, setProblems] = useState<Problems>({});
  const dirty = !sameDraft(draft, saved);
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
    <form onSubmit={(event) => void submit(event)} noValidate aria-label="Limits and usage" className="flex min-w-0 flex-col gap-8">
      {/* Above the counted numbers, whose list grows with every provider and storage. */}
      <div className="section-columns">
        <MasterSwitches switches={draft.switches} shipped={usage.shipped} ranges={usage.ranges} tried={problems["switches"] !== undefined} onChange={(switches) => change({ ...draft, switches })} />
        {children}
      </div>
      <p className=" break-anywhere text-fg-muted">What is used, and where to warn or stop. Counted by Euno, so your provider's own figures may differ. Use whole numbers. An empty box means no limit.</p>
      {usage.rows.length === 0 ? <EmptyState compact title="Nothing is counted on this setup." /> : null}
      {USAGE_PARTS.map(([title, holds]) => {
        const rows = usage.rows.filter((row) => partOf(row.metric) === holds);
        return rows.length === 0 ? null : (
          <Section key={title} title={title}>
            <div className="card-columns">
              {rows.map((row) => {
                const id = idOf(row);
                const boxes = draft.rows[id];
                return boxes === undefined ? null : <UsageRow key={id} row={row} boxes={boxes} problem={problems[id]} onChange={(next) => change({ ...draft, rows: { ...draft.rows, [id]: next } })} />;
              })}
            </div>
          </Section>
        );
      })}
      <SaveBar result={limits.result} dirty={dirty} saving={limits.busy} onDiscard={() => { limits.clearResult(); setProblems({}); setDraft(saved); }} />
    </form>
  );
}

/** The Admin "Limits and usage" settings page (ux-spec 6.7). */
export function LimitsScreen() {
  const limits = useLimits();
  const { load, reload } = limits;
  return (
    <>
      <TopBar title="Limits and usage" />
      <div className="min-w-0 p-3 tablet:p-6">
        {load.status === "loading" ? (
          <LoadingRows label="Loading limits and usage" className="max-w-180" />
        ) : load.status === "error" ? (
          <ErrorState title="Could not load limits and usage" action={<Button onClick={reload}>Try again</Button>}>
            Check your connection and try again.
          </ErrorState>
        ) : (
          <Guided>
            <div className="guide-wide flex min-w-0 flex-col gap-8">
              {/* A fresh read (after a plan is applied) starts the form again from the new numbers. */}
              <Form key={load.round} usage={load.value} limits={limits}>
                <Explained name="choosing limits" pieces={[{ title: "Choose your limits" }]}>
                  <PlanSection presets={load.value.presets} busy={limits.busy} onApply={(plans) => void limits.applyPreset(plans)} onKeep={(plans) => void limits.keepNumbers(plans)} />
                </Explained>
                <StorageSection />
              </Form>
            </div>
          </Guided>
        )}
      </div>
    </>
  );
}
