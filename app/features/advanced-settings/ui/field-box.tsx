import { TextField } from "../../../shared/ui/field";
import { NumberField } from "../../../shared/ui/number-field";
import { SelectField } from "../../../shared/ui/select";
import { Switch } from "../../../shared/ui/toggle";
import { RATE_PARTS, type Field, type Form } from "../../../entities/settings/fields";
import { labelOf } from "../model/words";

interface Props {
  readonly group: string;
  readonly field: Field;
  readonly form: Form;
  readonly bad: boolean;
  readonly onChange: (name: string, value: string | boolean) => void;
}

const badText = (f: Field): string => (f.min !== undefined && f.max !== undefined ? `Enter a number from ${f.min} to ${f.max}.` : "Enter a number.");

/** One setting: a switch, a choice, or one or two text boxes. */
export function FieldBox({ group, field, form, bad, onChange }: Props) {
  const label = labelOf(field.name);
  const box = (name: string, text: string, hint: string, numeric: boolean) => (
    <TextField
      key={name}
      label={text}
      name={`${group}-${name}`}
      {...(numeric ? { inputMode: "decimal" as const } : { autoCapitalize: "none", spellCheck: false })}
      value={String(form[name] ?? "")}
      onChange={(event) => onChange(name, event.target.value)}
      {...(hint === "" ? {} : { hint })}
      {...(bad ? { error: badText(field) } : {})}
    />
  );
  if (field.kind === "flag") return <Switch label={label} checked={form[field.name] === true} onCheckedChange={(on) => onChange(field.name, on)} />;
  if (field.kind === "choice") {
    const options = (field.options ?? []).map((value) => ({ value, label: labelOf(value) }));
    return <SelectField label={label} options={options} value={String(form[field.name] ?? "")} onChange={(event) => onChange(field.name, event.target.value)} />;
  }
  if (field.kind === "rate") {
    return (
      <div className="grid min-w-0 grid-cols-1 gap-3 tablet:grid-cols-2">
        {RATE_PARTS.map((part) => (
          <NumberField
            key={part}
            label={`${label}: ${part === "maxRequests" ? "most times" : "every (seconds)"}`}
            name={`${group}-${field.name}:${part}`}
            range={field.parts?.[part]}
            checked={bad}
            value={String(form[`${field.name}:${part}`] ?? "")}
            onChange={(event) => onChange(`${field.name}:${part}`, event.target.value)}
          />
        ))}
      </div>
    );
  }
  if (field.kind === "words" || field.kind === "numbers") return box(field.name, label, "Separate several with commas.", false);
  if (field.kind !== "number") return box(field.name, label, "", false);
  return <NumberField label={label} name={`${group}-${field.name}`} range={field} whole={field.whole} checked={bad} value={String(form[field.name] ?? "")} onChange={(event) => onChange(field.name, event.target.value)} />;
}
