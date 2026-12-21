import { Button } from "../../../shared/ui/button";
import { cx } from "../../../shared/ui/cx";
import { dayLabel, hourLabel, hoursOf, shortDayLabel, type HourCell } from "../model/calendar";
import { AiringCard, type CalendarProps } from "./calendar-view";

function Cell({ cell, day, nowMs, timeZone, playlists, onOpen, onNew }: { cell: HourCell; day: number } & Pick<CalendarProps, "nowMs" | "timeZone" | "playlists" | "onOpen" | "onNew">) {
  const empty = cell.starting.length === 0 && cell.running.length === 0;
  return (
    <td className={cx("border border-line p-1 align-top", cell.running.length > 0 && "bg-surface-muted")}>
      {cell.running.map((airing) => (
        <p key={`${airing.show.id}-${airing.startUtcMs}`} className="text-caption break-anywhere text-fg-muted">
          {airing.show.title} continues
        </p>
      ))}
      {cell.starting.length === 0 ? null : (
        <ul className="flex min-w-0 flex-col gap-1">
          {cell.starting.map((airing) => (
            <AiringCard key={`${airing.show.id}-${airing.startUtcMs}`} airing={airing} nowMs={nowMs} timeZone={timeZone} playlists={playlists} onOpen={onOpen} />
          ))}
        </ul>
      )}
      {/* An empty slot is a shortcut for a pointer; the keyboard has "New show" and "Add show", so these are not tab stops. */}
      {empty ? <button type="button" tabIndex={-1} aria-label={`New show on ${dayLabel(day)} at ${hourLabel(cell.hour)}`} onClick={() => onNew(day, hourLabel(cell.hour))} className="block min-h-touch w-full rounded-control hover:bg-control-hover" /> : null}
    </td>
  );
}

/** The hour-by-hour grid for a day or a week (ux-spec 5.4): one row per hour on the station's clock. */
export function HourGrid({ view, days, today, nowMs, timeZone, playlists, onOpen, onNew }: CalendarProps) {
  const columns = days.map((day) => ({ day: day.day, hours: hoursOf(day, timeZone) }));
  return (
    <table aria-label={view === "day" ? "Day by hour" : "Week by hour"} className="w-full table-fixed border-collapse">
      <thead>
        <tr>
          <th scope="col" className="w-16 border border-line p-1 text-left text-caption font-semibold">
            Time
          </th>
          {columns.map(({ day }) => (
            <th key={day} scope="col" className="border border-line p-1 text-left align-top text-caption font-semibold break-anywhere">
              <span className="block">{day === today ? `Today, ${shortDayLabel(day)}` : shortDayLabel(day)}</span>
              <Button variant="quiet" aria-label={`New show on ${dayLabel(day)}`} onClick={() => onNew(day)}>
                Add
              </Button>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {Array.from({ length: 24 }, (_, hour) => (
          <tr key={hour}>
            <th scope="row" className="border border-line p-1 text-left align-top text-caption font-semibold text-fg-muted">
              {hourLabel(hour)}
            </th>
            {columns.map(({ day, hours }) => (
              <Cell key={day} cell={hours[hour] as HourCell} day={day} nowMs={nowMs} timeZone={timeZone} playlists={playlists} onOpen={onOpen} onNew={onNew} />
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
