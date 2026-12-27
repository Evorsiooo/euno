import { Explained, Guided } from "../../../entities/guides/guide";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useGroup } from "../../../entities/settings/useGroup";
import { field } from "../../../entities/session/json";
import { Button } from "../../../shared/ui/button";
import { LoadingRows } from "../../../shared/ui/loading";
import { Notice } from "../../../shared/ui/notice";
import { ProgressBar } from "../../../shared/ui/progress";
import { SaveBar } from "../../../shared/ui/save-bar";
import { Section } from "../../../shared/ui/section";
import { StatusBadge } from "../../../shared/ui/status-badge";
import { EmptyState, ErrorState } from "../../../shared/ui/states";
import { Switch } from "../../../shared/ui/toggle";
import { TopBar } from "../../../shared/ui/top-bar";
import { bytesFromGb, gbText, sizeText } from "../../../entities/storage/size";
import type { Target } from "../../../entities/storage/targets";
import { useGroupRules, type GroupRules } from "../../../entities/settings/useDescribed";
import { NumberField } from "../../../shared/ui/number-field";
import { ResetDefaults } from "../../../shared/ui/reset-defaults";
import { useStorage, type TestState } from "../model/useStorage";
import { AddStorage, AddedControls } from "./added-storage";

type Saved = { readonly primaryEnabled: boolean; readonly primaryPriority: number; readonly primarySoftCapBytes: number; readonly maxAddedTargets: number; readonly warnAtPercent: number };

function parseSettings(settings: unknown): Saved | null {
  const [primaryEnabled, primaryPriority, primarySoftCapBytes] = [field(settings, "primaryEnabled"), field(settings, "primaryPriority"), field(settings, "primarySoftCapBytes")];
  const maxAddedTargets = field(settings, "maxAddedTargets");
  const warnAtPercent = field(settings, "warnAtPercent");
  return typeof primaryEnabled === "boolean" && typeof primaryPriority === "number" && typeof primarySoftCapBytes === "number" && typeof maxAddedTargets === "number" && typeof warnAtPercent === "number"
    ? { primaryEnabled, primaryPriority, primarySoftCapBytes, maxAddedTargets, warnAtPercent }
    : null;
}

const percent = (used: number, cap: number): number => (cap > 0 ? Math.min(100, Math.round((used / cap) * 100)) : 100);

function stateOf(target: Target) {
  if (!target.usable) return <StatusBadge signal="error">Needs its key</StatusBadge>;
  if (target.usedBytes >= target.softCapBytes) return <StatusBadge signal="error">Full</StatusBadge>;
  return target.enabled ? <StatusBadge signal="synced">Taking uploads</StatusBadge> : <StatusBadge signal="warn">Uploads off</StatusBadge>;
}

/** Testing the connection, with what came of it. */
function Test({ state, onTest }: { state: TestState | undefined; onTest: () => void }) {
  return (
    <>
      <Button onClick={onTest} disabled={state === "testing"} focusableWhenDisabled>
        {state === "testing" ? "Testing" : "Test connection"}
      </Button>
      {state === "ok" ? <Notice tone="synced">Connected.</Notice> : null}
      {state === "failed" ? <Notice tone="error">Could not connect. Check the details and try again.</Notice> : null}
    </>
  );
}

/** One storage in one box: how full it is first, then its settings, then what can be done with it. */
function TargetBlock({ target, children }: { target: Target; children?: ReactNode }) {
  return (
    <Section className="card-cell rounded-surface border border-line bg-surface px-4 py-3" title={target.name ?? "This server"} description={target.name === null ? "Set up together with your server." : "A storage you added (S3-compatible)."} aside={stateOf(target)}>
      <div className="flex min-w-0 flex-col gap-1">
        <p className="break-anywhere">
          {sizeText(target.usedBytes)} used of {sizeText(target.softCapBytes)}, estimated by Euno.
        </p>
        <ProgressBar label="Space used" value={percent(target.usedBytes, target.softCapBytes)} />
      </div>
      {target.usedBytes >= target.softCapBytes ? <Notice tone="error">Storage is full. New uploads are refused.</Notice> : null}
      {target.usable ? null : <Notice tone="error">The key has to be entered again.</Notice>}
      {children}
    </Section>
  );
}

/**
 * The storage settings group. Its fields stand in two boxes (this server's, and the rules for all storages) but are one
 * form with one save, so every box names that form.
 */
function useCapForm(initial: Saved, saver: ReturnType<typeof useGroup<Saved>>) {
  const [saved, setSaved] = useState(initial);
  const [on, setOn] = useState(initial.primaryEnabled);
  const [cap, setCap] = useState(() => gbText(initial.primarySoftCapBytes));
  const [most, setMost] = useState(() => String(initial.maxAddedTargets));
  const [warnAt, setWarnAt] = useState(() => String(initial.warnAtPercent));
  const [bad, setBad] = useState(false);
  const sent = useRef(initial);
  useEffect(() => {
    if (saver.result === "saved") setSaved(sent.current);
  }, [saver.result]);
  const edit = () => saver.clearResult();
  const show = (value: Saved) => {
    edit();
    setBad(false);
    setOn(value.primaryEnabled);
    setCap(gbText(value.primarySoftCapBytes));
    setMost(String(value.maxAddedTargets));
    setWarnAt(String(value.warnAtPercent));
  };
  return {
    on,
    cap,
    most,
    warnAt,
    bad,
    setOn: (next: boolean) => (edit(), setOn(next)),
    setCap: (next: string) => (edit(), setCap(next)),
    setMost: (next: string) => (edit(), setMost(next)),
    setWarnAt: (next: string) => (edit(), setWarnAt(next)),
    dirty: on !== saved.primaryEnabled || cap !== gbText(saved.primarySoftCapBytes) || most !== String(saved.maxAddedTargets) || warnAt !== String(saved.warnAtPercent),
    reset: show,
    discard: () => show(saved),
    submit: (event: FormEvent) => {
      event.preventDefault();
      const bytes = bytesFromGb(cap);
      setBad(bytes === null);
      if (bytes === null) return;
      // The server holds the range; a value outside it comes back as "check the details".
      sent.current = { ...saved, primaryEnabled: on, primarySoftCapBytes: bytes, maxAddedTargets: Number(most.trim() === "" ? Number.NaN : most), warnAtPercent: Number(warnAt.trim() === "" ? Number.NaN : warnAt) };
      saver.save(sent.current);
    },
  };
}

const FORM = "storage-limits";

function Loading() {
  return (
    <LoadingRows label="Loading storage" rows={2} className="max-w-180" />
  );
}

function Loaded({ targets, initial, rules, saver, tests, onTest, reload, onAdd, onBackups }: { onAdd: () => void; onBackups: () => void; targets: readonly Target[]; initial: Saved; rules: GroupRules; saver: ReturnType<typeof useGroup<Saved>>; tests: Readonly<Record<string, TestState | undefined>>; onTest: (id: string) => void; reload: () => void }) {
  const form = useCapForm(initial, saver);
  const defaults = parseSettings(rules.defaults);
  return (
    <Guided>
      <div className="guide-wide flex min-w-0 flex-col gap-8">
        <div className="section-columns">
        <Explained name="storage" pieces={[{ title: "Add storage for your music", part: "" }]}>
          <Section title="All storages" description="Rules that are not about one storage.">
            <NumberField form={FORM} label="Most storages that can be added" name="storage-most" range={rules.range("maxAddedTargets")} value={form.most} onChange={(e) => form.setMost(e.target.value)} />
            <NumberField form={FORM} label="Say storage is nearly full at (percent)" name="storage-warn" range={rules.range("warnAtPercent")} value={form.warnAt} onChange={(e) => form.setWarnAt(e.target.value)} />
            {defaults === null ? null : <ResetDefaults page="storage" onReset={() => form.reset(defaults)} />}
          </Section>
        </Explained>
        </div>
        <Section title="Your storages" description="Where uploaded files are kept. Each box below is one storage. New uploads go to the first one with room.">
          <div className="flex min-w-0 flex-wrap gap-2">
            <Button variant="primary" onClick={onAdd}>
              Add storage
            </Button>
            <Button onClick={onBackups}>Backups</Button>
          </div>
        {targets.length === 0 ? (
          <EmptyState title="No storage yet">Add one to upload tracks.</EmptyState>
        ) : (
          <div className="card-columns">
          {targets.map((target) => (
            <TargetBlock key={target.id} target={target}>
              {target.name === null ? (
                <>
                  <Switch label="Take new uploads" checked={form.on} onCheckedChange={form.setOn} />
                  <NumberField form={FORM} label="Stop uploading at (GB)" name="storage-cap" range={{ min: 0 }} whole={false} checked={form.bad} hint="1 GB is 1,000,000,000 bytes. Files already stored stay." value={form.cap} onChange={(e) => form.setCap(e.target.value)} />
                  {target.enabled ? (
                    <div className="flex min-w-0 flex-wrap items-center gap-3 border-t border-line pt-3">
                      <Test state={tests[target.id]} onTest={() => onTest(target.id)} />
                    </div>
                  ) : null}
                </>
              ) : (
                <AddedControls target={target} onChanged={reload} test={target.enabled ? <Test state={tests[target.id]} onTest={() => onTest(target.id)} /> : null} />
              )}
            </TargetBlock>
          ))}
          </div>
        )}
        </Section>
        <form id={FORM} onSubmit={form.submit} noValidate aria-label="Storage limits">
          <SaveBar result={saver.result} dirty={form.dirty} saving={saver.saving} onDiscard={form.discard} />
        </form>
      </div>
    </Guided>
  );
}

function Body({ adding, onAdding, onBackups }: { adding: boolean; onAdding: (open: boolean) => void; onBackups: () => void }) {
  const storage = useStorage();
  const saver = useGroup("storage", parseSettings);
  const rules = useGroupRules("storage");
  const { reload } = storage;
  // New numbers after a save: the cap and the on/off switch change what the list shows.
  useEffect(() => {
    if (saver.result === "saved") reload();
  }, [saver.result, reload]);

  if (storage.load.status === "error" || saver.load.status === "error") {
    const retry = () => {
      reload();
      saver.reload();
    };
    return (
      <div className="flex min-w-0 flex-col items-start gap-4">
        {/* Backups do not depend on what failed here. */}
        <Button onClick={onBackups}>Backups</Button>
        <ErrorState title="Could not load these settings" action={<Button onClick={retry}>Try again</Button>}>
          Check your connection and try again.
        </ErrorState>
      </div>
    );
  }
  if (storage.load.status === "loading" || saver.load.status === "loading") return <Loading />;
  return (
    <>
      <Loaded targets={storage.load.targets} initial={saver.load.value} rules={rules} saver={saver} tests={storage.tests} onTest={(id) => void storage.test(id)} reload={reload} onAdd={() => onAdding(true)} onBackups={onBackups} />
      <AddStorage open={adding} onOpenChange={onAdding} onAdded={reload} />
    </>
  );
}

/** The Admin "Storage" settings page (ux-spec 6.4). */
export function StorageScreen({ onBackups }: { onBackups: () => void }) {
  const [adding, setAdding] = useState(false);
  return (
    <>
      <TopBar title="Storage" />
      <div className="min-w-0 p-3 tablet:p-6">
        <Body adding={adding} onAdding={setAdding} onBackups={onBackups} />
      </div>
    </>
  );
}
