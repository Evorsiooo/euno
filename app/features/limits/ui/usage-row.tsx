import { sizeText } from "../../../entities/storage/size";
import { NumberField } from "../../../shared/ui/number-field";
import { StatusBadge } from "../../../shared/ui/status-badge";
import { Switch } from "../../../shared/ui/toggle";
import { idOf, titleOf, type Boxes, type Row } from "../model/limits";

interface Props {
  readonly row: Row;
  readonly boxes: Boxes;
  readonly problem: string | undefined;
  readonly onChange: (boxes: Boxes) => void;
}

const number = new Intl.NumberFormat("en");

const WHEN = { day: "used today", month: "used this month", current: "stored now" } as const;

/** One thing that is counted: how much is used, and its two limits. */
export function UsageRow({ row, boxes, problem, onChange }: Props) {
  const name = titleOf(row);
  const bytes = row.unit === "bytes";
  const amount = bytes ? sizeText(row.used) : `${number.format(row.used)} ${row.unit}`;
  const typed = { inputMode: bytes ? ("decimal" as const) : ("numeric" as const), whole: !bytes };
  const gb = bytes ? " (GB)" : "";
  return (
    <fieldset className="card-cell flex min-w-0 flex-col gap-2 rounded-surface border border-line bg-surface p-3">
      <legend className="sr-only">{name}</legend>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 font-semibold break-anywhere" aria-hidden="true">
          {name}
        </span>
        {row.state === "hard" ? <StatusBadge signal="error">At the limit</StatusBadge> : row.state === "soft" ? <StatusBadge signal="warn">Near the limit</StatusBadge> : null}
      </div>
      <p className="break-anywhere text-fg-muted">
        {amount} {WHEN[row.window]}, estimated by Euno.
      </p>
      <div className="grid min-w-0 grid-cols-1 gap-3 tablet:grid-cols-2">
        <NumberField range={{ min: 0 }} optional label={`${row.metric.startsWith("voice.") ? "Move to backup at" : "Warn at"}${gb}`} name={`${idOf(row)}-soft`} {...typed} value={boxes.soft} onChange={(e) => onChange({ ...boxes, soft: e.target.value })} />
        <NumberField range={{ min: 0 }} optional label={`Stop at${gb}`} name={`${idOf(row)}-hard`} {...typed} value={boxes.hard} onChange={(e) => onChange({ ...boxes, hard: e.target.value })} problem={problem} />
      </div>
      <Switch label="Use this limit" checked={boxes.on} onCheckedChange={(on) => onChange({ ...boxes, on })} />
    </fieldset>
  );
}
