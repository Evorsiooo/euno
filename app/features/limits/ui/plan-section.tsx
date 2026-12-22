import { Button } from "../../../shared/ui/button";
import { ConfirmDialog } from "../../../shared/ui/dialog";
import { Section } from "../../../shared/ui/section";
import type { Preset } from "../model/limits";

/** The first-run question: a free plan's dated numbers, or your own. Nothing is applied without asking. */
export function PlanSection({ presets, busy, onApply }: { presets: readonly Preset[]; busy: boolean; onApply: (id: string) => void }) {
  return (
    <Section title="Your plan" description="Free plan, paid plan or custom? A free plan fills in its published limits. On a paid plan, or for your own numbers, type them under Usage.">
      <ul className="flex min-w-0 flex-col">
        {presets.map((preset) => (
          <li key={preset.id} className="flex min-w-0 flex-wrap items-center gap-3 border-b border-line py-2 last:border-b-0">
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="font-semibold break-anywhere">{preset.name}</span>
              <span className="text-caption break-anywhere text-fg-muted">
                Checked on {preset.checkedOn}.{" "}
                <a href={preset.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline">
                  Source
                </a>
              </span>
            </div>
            <ConfirmDialog
              trigger={<Button disabled={busy}>Use these limits</Button>}
              title={`Use the limits of ${preset.name}?`}
              description="The numbers for this plan replace the ones you have for the same things. Changes you have not saved are lost. You can change the numbers afterwards."
              confirmLabel="Use these limits"
              cancelLabel="Keep my numbers"
              tone="primary"
              onConfirm={() => onApply(preset.id)}
            />
          </li>
        ))}
      </ul>
    </Section>
  );
}
