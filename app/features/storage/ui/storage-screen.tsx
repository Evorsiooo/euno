import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useGroup } from "../../../entities/settings/useGroup";
import { field } from "../../../entities/session/json";
import { Button } from "../../../shared/ui/button";
import { Skeleton } from "../../../shared/ui/loading";
import { Notice } from "../../../shared/ui/notice";
import { ProgressBar } from "../../../shared/ui/progress";
import { SaveBar } from "../../../shared/ui/save-bar";
import { Section } from "../../../shared/ui/section";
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

function TargetBlock({ target, state, onTest, children }: { target: Target; state: TestState | undefined; onTest: () => void; children?: ReactNode }) {
  return (
    <Section title={target.name ?? "This server"} description={`${sizeText(target.usedBytes)} used of ${sizeText(target.softCapBytes)}, estimated by Euno.`}>
      <ProgressBar label="Space used" value={percent(target.usedBytes, target.softCapBytes)} />
      {target.usedBytes >= target.softCapBytes ? <Notice tone="error">Storage is full. New uploads are refused.</Notice> : null}
      {target.enabled ? (
        <>
          <Button onClick={onTest} disabled={state === "testing"} focusableWhenDisabled className="self-start">
            {state === "testing" ? "Testing" : "Test connection"}
          </Button>
          {state === "ok" ? <Notice tone="synced">Connected.</Notice> : null}
          {state === "failed" ? <Notice tone="error">Could not connect. Check the details and try again.</Notice> : null}
        </>
      ) : (
        <p className="text-fg-muted">New uploads are turned off.</p>
      )}
      {target.usable ? null : <Notice tone="error">The key has to be entered again.</Notice>}
      {children}
    </Section>
  );
}

/** `main`: the station keeps files on its own server, so that storage's switch and size limit are shown too. */
function CapForm({ initial, rules, saver, main }: { rules: GroupRules; initial: Saved; saver: ReturnType<typeof useGroup<Saved>>; main: boolean }) {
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
  const dirty = on !== saved.primaryEnabled || cap !== gbText(saved.primarySoftCapBytes) || most !== String(saved.maxAddedTargets) || warnAt !== String(saved.warnAtPercent);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const bytes = bytesFromGb(cap);
    setBad(bytes === null);
    if (bytes === null) return;
    // The server holds the range; a value outside it comes back as "check the details".
    sent.current = { ...saved, primaryEnabled: on, primarySoftCapBytes: bytes, maxAddedTargets: Number(most.trim() === "" ? Number.NaN : most), warnAtPercent: Number(warnAt.trim() === "" ? Number.NaN : warnAt) };
    saver.save(sent.current);
  };
  const edit = () => saver.clearResult();
  const defaults = parseSettings(rules.defaults);
  return (
    <form onSubmit={submit} noValidate aria-label="Storage limits" className={`flex min-w-0 flex-col gap-3 ${main ? "" : "pt-4"}`}>
      {main ? (
        <>
          <Switch label="Take new uploads" checked={on} onCheckedChange={(next) => (edit(), setOn(next))} />
          <NumberField
            label="Stop uploading at (GB)"
            name="storage-cap"
            range={{ min: 0 }}
            whole={false}
            checked={bad}
            hint="1 GB is 1,000,000,000 bytes. Files already stored stay."
            value={cap}
            onChange={(e) => (edit(), setCap(e.target.value))}
          />
        </>
      ) : null}
      <NumberField label="Most storages that can be added" name="storage-most" range={rules.range("maxAddedTargets")} value={most} onChange={(e) => (edit(), setMost(e.target.value))} />
      <NumberField label="Say storage is nearly full at (percent)" name="storage-warn" range={rules.range("warnAtPercent")} value={warnAt} onChange={(e) => (edit(), setWarnAt(e.target.value))} />
      {defaults === null ? null : (
        <ResetDefaults
          page="storage"
          onReset={() => {
            edit();
            setBad(false);
            setOn(defaults.primaryEnabled);
            setCap(gbText(defaults.primarySoftCapBytes));
            setMost(String(defaults.maxAddedTargets));
            setWarnAt(String(defaults.warnAtPercent));
          }}
        />
      )}
      <SaveBar result={saver.result}
        dirty={dirty}
        saving={saver.saving}
        onDiscard={() => {
          edit();
          setBad(false);
          setOn(saved.primaryEnabled);
          setCap(gbText(saved.primarySoftCapBytes));
          setMost(String(saved.maxAddedTargets));
          setWarnAt(String(saved.warnAtPercent));
        }}
      />
    </form>
  );
}

function Loading() {
  return (
    <div role="status" aria-label="Loading storage" className="flex max-w-180 flex-col gap-2">
      <Skeleton className="h-touch" />
      <Skeleton className="h-touch" />
    </div>
  );
}

function Body() {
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
      <ErrorState title="Could not load these settings" action={<Button onClick={retry}>Try again</Button>}>
        Check your connection and try again.
      </ErrorState>
    );
  }
  if (storage.load.status === "loading" || saver.load.status === "loading") return <Loading />;
  const { targets } = storage.load;
  const limits = saver.load.value;
  return (
    <div className="flex max-w-180 min-w-0 flex-col">
      {targets.length === 0 ? (
        <EmptyState title="No storage yet">Add one below to upload tracks.</EmptyState>
      ) : (
        targets.map((target) => (
          <TargetBlock key={target.id} target={target} state={storage.tests[target.id]} onTest={() => void storage.test(target.id)}>
            {target.name === null ? <CapForm initial={limits} rules={rules} saver={saver} main /> : <AddedControls target={target} onChanged={reload} />}
          </TargetBlock>
        ))
      )}
      {targets.some((target) => target.name === null) ? null : <CapForm initial={limits} rules={rules} saver={saver} main={false} />}
      <AddStorage onAdded={reload} />
    </div>
  );
}

/** The Admin "Storage" settings page (ux-spec 6.4). */
export function StorageScreen({ onBackups }: { onBackups: () => void }) {
  return (
    <>
      <TopBar title="Storage" end={<Button onClick={onBackups}>Backups</Button>} />
      <div className="min-w-0 p-3 tablet:p-6">
        <Body />
      </div>
    </>
  );
}
