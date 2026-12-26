import { useId, useState } from "react";
import { Button } from "../../../shared/ui/button";
import { ConfirmDialog } from "../../../shared/ui/dialog";
import { Section } from "../../../shared/ui/section";
import { StatusBadge } from "../../../shared/ui/status-badge";
import { Checkbox } from "../../../shared/ui/toggle";
import type { Preset } from "../model/limits";

type PlanActions = { busy: boolean; onApply: (plans: readonly Preset[]) => void; onKeep: (plans: readonly Preset[]) => void };

/** What the provider changed, with the choice to take it or not. Nothing changes until one is picked. */
function PlanChanged({ preset, busy, onApply, onKeep }: { preset: Preset } & PlanActions) {
  return (
    <div className="flex min-w-0 flex-col gap-2 pt-1 pb-2 pl-8">
      <ul className="min-w-0 break-anywhere">
        {preset.changes.map((change) => (
          <li key={change}>{change}</li>
        ))}
      </ul>
      <div className="flex min-w-0 flex-wrap gap-2">
        <ConfirmDialog
          trigger={
            <Button disabled={busy} focusableWhenDisabled aria-label={`Use the new limits of ${preset.name}`}>
              Use new limits
            </Button>
          }
          title={`Use the new limits of ${preset.name}?`}
          description="They replace the numbers you have for the same things. Changes you have not saved are lost."
          confirmLabel="Use new limits"
          cancelLabel="Not now"
          tone="primary"
          onConfirm={() => onApply([preset])}
        />
        <ConfirmDialog
          trigger={
            <Button variant="secondary" disabled={busy} focusableWhenDisabled aria-label={`Keep my numbers for ${preset.name}`}>
              Keep my numbers
            </Button>
          }
          title={`Keep your numbers for ${preset.name}?`}
          description="This change is not shown again. Changes you have not saved are lost."
          confirmLabel="Keep my numbers"
          cancelLabel="Not now"
          tone="primary"
          onConfirm={() => onKeep([preset])}
        />
      </div>
    </div>
  );
}

function PlanRow({ preset, ticked, onTick, ...actions }: { preset: Preset; ticked: boolean; onTick: (next: boolean) => void } & PlanActions) {
  const about = useId();
  return (
    <li className="flex min-w-0 flex-col border-b border-line py-1 last:border-b-0">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3">
        <Checkbox label={preset.name} checked={ticked} onCheckedChange={onTick} aria-describedby={about} className="min-w-0 font-semibold" />
        {preset.inUse ? <StatusBadge signal="synced">In use</StatusBadge> : null}
        {preset.changes.length > 0 ? <StatusBadge signal="warn">Limits changed</StatusBadge> : null}
      </div>
      <span id={about} className="pl-8 text-caption break-anywhere text-fg-muted">
        {preset.voiceNotSetUp ? "Voice service not set up on this site. " : null}
        Checked on {preset.checkedOn}.{" "}
        <a href={preset.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline">
          Source
        </a>
      </span>
      {preset.changes.length > 0 ? <PlanChanged preset={preset} {...actions} /> : null}
    </li>
  );
}

/**
 * The first-run question: a free plan's dated numbers, or your own. The list holds the plans that fit where the
 * station runs. Nothing is applied without asking.
 */
export function PlanSection({ presets, busy, onApply, onKeep }: { presets: readonly Preset[] } & PlanActions) {
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const chosen = presets.filter((preset) => ticked.has(preset.id));
  const all = presets.length > 0 && chosen.length === presets.length;
  const tick = (id: string, on: boolean) => setTicked((before) => new Set(on ? [...before, id] : [...before].filter((other) => other !== id)));
  return (
    <Section title="Your plans" description="Tick the free plans you use to fill in their published limits. On a paid plan, or for your own numbers, type them under Usage.">
      <Checkbox
        label="Select all free plans"
        checked={all}
        indeterminate={chosen.length > 0 && !all}
        onCheckedChange={(on) => setTicked(new Set(on ? presets.map((preset) => preset.id) : []))}
      />
      <ul className="flex min-w-0 flex-col border-t border-line">
        {presets.map((preset) => (
          <PlanRow key={preset.id} preset={preset} ticked={ticked.has(preset.id)} onTick={(on) => tick(preset.id, on)} busy={busy} onApply={onApply} onKeep={onKeep} />
        ))}
      </ul>
      <ConfirmDialog
        trigger={
          <Button disabled={busy || chosen.length === 0} focusableWhenDisabled className="self-start">
            Use these limits
          </Button>
        }
        title={chosen.length === 1 ? `Use the limits of ${chosen[0]?.name ?? ""}?` : `Use the limits of ${chosen.length} plans?`}
        description="The numbers for what you ticked replace the ones you have for the same things. Changes you have not saved are lost. You can change the numbers afterwards."
        confirmLabel="Use these limits"
        cancelLabel="Keep my numbers"
        tone="primary"
        onConfirm={() => onApply(chosen)}
      />
    </Section>
  );
}
