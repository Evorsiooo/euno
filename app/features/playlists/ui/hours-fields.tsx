import { Button } from "../../../shared/ui/button";
import { TextField } from "../../../shared/ui/field";
import { Notice } from "../../../shared/ui/notice";
import { Checkbox, Switch } from "../../../shared/ui/toggle";
import { WEEK, type HoursForm } from "../model/hours";

/** "When it plays" (ux-spec 5.3): all the time, or chosen days, time ranges and dates in the station's time zone. */
export function HoursFields({ form, maxWindows, problem, onChange }: { form: HoursForm; maxWindows: number; problem: string | null; onChange: (form: HoursForm) => void }) {
  const set = <K extends keyof HoursForm>(key: K, value: HoursForm[K]) => onChange({ ...form, [key]: value });
  const setWindow = (index: number, key: "from" | "to", value: string) => set("windows", form.windows.map((w, i) => (i === index ? { ...w, [key]: value } : w)));
  return (
    <fieldset className="flex min-w-0 flex-col gap-3">
      <legend className="mb-1 text-caption font-semibold text-fg">When it plays</legend>
      <Switch label="Only at certain times" checked={form.limited} onCheckedChange={(checked) => set("limited", checked)} />
      {form.limited ? (
        <>
          <p className="text-caption text-fg-muted">In the station's time zone. A range that ends before it starts runs past midnight.</p>
          <div role="group" aria-label="Days" className="grid min-w-0 grid-cols-2 gap-x-3 tablet:grid-cols-4">
            {WEEK.map(({ day, label }) => (
              <Checkbox key={day} label={label} checked={form.days.includes(day)} onCheckedChange={(checked) => set("days", checked ? [...form.days, day] : form.days.filter((d) => d !== day))} />
            ))}
          </div>
          {form.windows.length === 0 ? <p className="text-caption text-fg-muted">No time range, so it plays the whole day.</p> : null}
          {form.windows.map((window, index) => (
            <div key={index} role="group" aria-label={`Time range ${index + 1}`} className="flex min-w-0 flex-wrap items-end gap-3">
              <TextField label="From" name={`from-${index}`} type="time" value={window.from} onChange={(e) => setWindow(index, "from", e.target.value)} />
              <TextField label="Until" name={`to-${index}`} type="time" value={window.to} onChange={(e) => setWindow(index, "to", e.target.value)} />
              <Button variant="secondary" aria-label={`Remove time range ${index + 1}`} onClick={() => set("windows", form.windows.filter((_, i) => i !== index))}>
                Remove
              </Button>
            </div>
          ))}
          {form.windows.length < maxWindows ? (
            <Button variant="secondary" className="self-start" onClick={() => set("windows", [...form.windows, { from: "", to: "" }])}>
              Add time range
            </Button>
          ) : null}
          <div className="grid min-w-0 grid-cols-1 gap-3 tablet:grid-cols-2">
            <TextField label="First date (optional)" name="from-date" type="date" value={form.fromDate} onChange={(e) => set("fromDate", e.target.value)} />
            <TextField label="Last date (optional)" name="to-date" type="date" value={form.toDate} onChange={(e) => set("toDate", e.target.value)} />
          </div>
        </>
      ) : null}
      {problem === null ? null : <Notice tone="error">{problem}</Notice>}
    </fieldset>
  );
}
