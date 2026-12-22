import { NumberField } from "../../../shared/ui/number-field";
import { StatusBadge } from "../../../shared/ui/status-badge";
import { Switch } from "../../../shared/ui/toggle";
import { idOf, providerName, type Boxes, type Row } from "../model/limits";

interface Props {
  readonly row: Row;
  readonly boxes: Boxes;
  readonly problem: string | undefined;
  readonly onChange: (boxes: Boxes) => void;
}

const number = new Intl.NumberFormat("en");

/** One thing that is counted: how much is used, and its two limits. */
export function UsageRow({ row, boxes, problem, onChange }: Props) {
  const name = `${row.label} (${providerName(row.provider)})`;
  return (
    <fieldset className="flex min-w-0 flex-col gap-2 border-b border-line py-3 last:border-b-0">
      <legend className="sr-only">{name}</legend>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 font-semibold break-anywhere" aria-hidden="true">
          {name}
        </span>
        {row.state === "hard" ? <StatusBadge signal="error">At the limit</StatusBadge> : row.state === "soft" ? <StatusBadge signal="warn">Near the limit</StatusBadge> : null}
      </div>
      <p className="break-anywhere text-fg-muted">
        {number.format(row.used)} {row.unit} used {row.window === "day" ? "today" : "this month"}, estimated by Euno.
      </p>
      <div className="grid min-w-0 grid-cols-1 gap-3 tablet:grid-cols-2">
        <NumberField range={{ min: 0 }} optional label={row.metric.startsWith("voice.") ? "Move to backup at" : "Warn at"} name={`${idOf(row)}-soft`} inputMode="numeric" value={boxes.soft} onChange={(e) => onChange({ ...boxes, soft: e.target.value })} />
        <NumberField range={{ min: 0 }} optional label="Stop at" name={`${idOf(row)}-hard`} inputMode="numeric" value={boxes.hard} onChange={(e) => onChange({ ...boxes, hard: e.target.value })} problem={problem} />
      </div>
      <Switch label="Use this limit" checked={boxes.on} onCheckedChange={(on) => onChange({ ...boxes, on })} />
    </fieldset>
  );
}
