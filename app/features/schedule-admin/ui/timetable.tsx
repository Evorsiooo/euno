import { offsetAt } from "../../../../core";
import { Timetable as Grid, hourText, type TimetableColumn } from "../../../shared/ui/timetable";
import { blocksOf, dayLabel, shortDayLabel, timeRange } from "../model/calendar";
import { describeAiring, type CalendarProps } from "./airing";

/** The admin's timetable (ux-spec 5.4). */
export function Timetable(props: CalendarProps) {
  const { days, today, nowMs, timeZone } = props;
  const nowMin = Math.round((nowMs + offsetAt(nowMs, timeZone) - today * 86_400_000) / 60_000);
  const columns: TimetableColumn[] = days.map((cell) => ({
    key: String(cell.day),
    heading: shortDayLabel(cell.day).dayAndDate,
    headingMore: shortDayLabel(cell.day).month,
    label: dayLabel(cell.day),
    today: cell.day === today,
    onNew: (hour) => props.onNew(cell.day, hour === undefined ? undefined : hourText(hour)),
    blocks: blocksOf(cell, timeZone).map(({ airing, startMin, endMin }) => {
      const { onNow, past, short, hosts, name } = describeAiring(airing, props);
      const range = timeRange(airing.startUtcMs, airing.endUtcMs, timeZone, cell.day);
      return {
        key: `${airing.show.id}-${airing.startUtcMs}`,
        startMin,
        endMin,
        lengthMin: (airing.endUtcMs - airing.startUtcMs) / 60_000,
        title: airing.show.title,
        detail: hosts === "" ? range : `${range} · ${hosts}`,
        detailNow: hosts,
        name,
        tone: airing.show.djs.length > 0 ? "accent" : "quiet",
        current: onNow,
        past,
        warn: short,
        onOpen: () => props.onOpen(airing),
      };
    }),
  }));
  return <Grid label={props.view === "day" ? "Day by hour" : "Week by hour"} columns={columns} nowMin={nowMin} />;
}
