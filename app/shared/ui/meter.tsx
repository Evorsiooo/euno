import { Meter as BaseMeter } from "@base-ui/react/meter";

/** A level that moves: a bar with its value written beside it, never the bar alone. It has no animation of its own. */
export function Meter({ label, value, text }: { label: string; value: number; text: string }) {
  return (
    <BaseMeter.Root value={value} min={0} max={100} getAriaValueText={() => text} className="flex min-w-0 flex-col gap-1">
      <div className="flex min-w-0 items-center justify-between gap-3 text-caption font-semibold">
        <BaseMeter.Label className="min-w-0 break-anywhere text-fg">{label}</BaseMeter.Label>
        <span className="tabular-nums text-fg-muted" aria-hidden="true">{text}</span>
      </div>
      <BaseMeter.Track className="h-3 w-full overflow-hidden rounded-pill border border-line-strong bg-surface-muted">
        <BaseMeter.Indicator className="h-full bg-ink" />
      </BaseMeter.Track>
    </BaseMeter.Root>
  );
}
