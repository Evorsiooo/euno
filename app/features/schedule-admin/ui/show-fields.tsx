import { useState } from "react";
import { airsOn } from "../../../../core";
import { Button } from "../../../shared/ui/button";
import { TextField } from "../../../shared/ui/field";
import { SelectField } from "../../../shared/ui/select";
import { Checkbox } from "../../../shared/ui/toggle";
import { dayLabel, dayOf } from "../model/calendar";
import { REPEATS, type Choice, type Person, type Problem, type ShowForm } from "../model/scheduleApi";

export type SetField = <K extends keyof ShowForm>(key: K, value: ShowForm[K]) => void;

type Props = { readonly form: ShowForm; readonly problem: Problem | null; readonly onChange: SetField };

const errorFor = (problem: Problem | null, name: Problem["field"]) => (problem?.field === name ? { error: problem.text } : {});

/** Whether the form's repeating show would start on that date (dates already skipped count). */
const airs = (form: ShowForm, date: string): boolean =>
  airsOn({ id: "", title: "", description: "", djIds: [], startDate: form.date, startTime: form.time, durationMinutes: 1, repeat: form.repeat, untilDate: form.until === "" ? null : form.until, skipDates: [] }, date);

function SkipDates({ form, onChange }: { form: ShowForm; onChange: (dates: readonly string[]) => void }) {
  const dates = form.skipDates;
  const [date, setDate] = useState("");
  const [refused, setRefused] = useState(false);
  const add = () => {
    if (date === "") return;
    if (!airs(form, date)) return setRefused(true);
    onChange([...new Set([...dates, date])].sort());
    setDate("");
  };
  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="text-caption font-semibold text-fg">Skip these dates</legend>
      <div className="flex min-w-0 flex-wrap items-end gap-3">
        <TextField label="Date to skip" type="date" value={date} onChange={(e) => (setRefused(false), setDate(e.target.value))} {...(refused ? { error: "The show does not air on that date." } : {})} />
        <Button onClick={add}>Add date</Button>
      </div>
      {dates.length === 0 ? null : (
        <ul className="flex min-w-0 flex-col gap-1">
          {dates.map((d) => (
            <li key={d} className="flex min-w-0 flex-wrap items-center justify-between gap-2">
              <span className="min-w-0 break-anywhere">{dayLabel(dayOf(d))}</span>
              <Button variant="quiet" aria-label={`Remove ${dayLabel(dayOf(d))}`} onClick={() => onChange(dates.filter((other) => other !== d))}>
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
    </fieldset>
  );
}

/** When the show is on: first date, start, length and how it repeats. */
export function TimeFields({ form, problem, timeZone, onChange: set }: Props & { readonly timeZone: string }) {
  return (
    <>
      <p className="text-caption break-anywhere text-fg-muted">Times are in the station's time zone: {timeZone}</p>
      <TextField label="Date" type="date" name="show-date" value={form.date} onChange={(e) => set("date", e.target.value)} {...errorFor(problem, "date")} />
      <TextField label="Starts" type="time" name="show-time" value={form.time} onChange={(e) => set("time", e.target.value)} {...errorFor(problem, "time")} />
      <TextField label="Length in minutes" name="show-length" inputMode="numeric" value={form.length} onChange={(e) => set("length", e.target.value)} {...errorFor(problem, "length")} />
      <SelectField label="Repeat" name="show-repeat" options={REPEATS} value={form.repeat} onChange={(e) => set("repeat", e.target.value as ShowForm["repeat"])} />
      {form.repeat === "none" ? null : (
        <>
          <TextField label="Last date (optional)" type="date" name="show-until" value={form.until} onChange={(e) => set("until", e.target.value)} {...errorFor(problem, "until")} />
          <SkipDates form={form} onChange={(dates) => set("skipDates", dates)} />
        </>
      )}
    </>
  );
}

/** What the show is: name, words about it, who hosts it and what plays when nobody is live. */
export function AboutFields({ form, problem, people, playlists, onChange: set }: Props & { readonly people: readonly Person[]; readonly playlists: readonly Choice[] }) {
  const pick = (id: string, on: boolean) => set("djIds", on ? [...form.djIds, id] : form.djIds.filter((other) => other !== id));
  return (
    <>
      <TextField label="Title" name="show-title" required value={form.title} onChange={(e) => set("title", e.target.value)} {...errorFor(problem, "title")} />
      <TextField label="Description (optional)" name="show-description" value={form.description} onChange={(e) => set("description", e.target.value)} />
      <fieldset className="flex min-w-0 flex-col">
        <legend className="text-caption font-semibold text-fg">DJs</legend>
        {people.map((person) => (
          <Checkbox key={person.id} label={person.username} checked={form.djIds.includes(person.id)} onCheckedChange={(on) => pick(person.id, on)} />
        ))}
      </fieldset>
      <SelectField
        label="Playlist if no one is live"
        name="show-playlist"
        options={[{ value: "", label: "Usual rotation" }, ...playlists.map((p) => ({ value: p.id, label: p.name }))]}
        value={form.playlistId}
        onChange={(e) => set("playlistId", e.target.value)}
      />
    </>
  );
}
