import { Progress as BaseProgress } from "@base-ui/react/progress";

/**
 * Progress bar for work over about 10 seconds (uploads, imports): shows percent done.
 * Pass value null when the amount is not known yet.
 */
export function ProgressBar({ label, value }: { label: string; value: number | null }) {
  return (
    <BaseProgress.Root value={value} min={0} max={100} className="flex min-w-0 flex-col gap-1">
      <div className="flex min-w-0 items-center justify-between gap-3 text-caption font-semibold">
        <BaseProgress.Label className="min-w-0 break-words text-fg">{label}</BaseProgress.Label>
        <BaseProgress.Value className="tabular-nums text-fg-muted" />
      </div>
      <BaseProgress.Track className="h-2 w-full overflow-hidden rounded-pill border border-line-strong bg-surface-muted">
        <BaseProgress.Indicator className="h-full rounded-pill bg-accent" />
      </BaseProgress.Track>
    </BaseProgress.Root>
  );
}
