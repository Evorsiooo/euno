import { Agenda } from "./agenda";
import type { CalendarProps } from "./airing";
import { MonthGrid } from "./month-grid";
import { Timetable } from "./timetable";

/** A day is a timetable at any width. A week or month is one from tablet width and a list on a phone. */
export function CalendarView(props: CalendarProps) {
  if (props.view === "day") return <Timetable {...props} />;
  return (
    <>
      <div className="hidden min-w-0 flex-1 flex-col tablet:flex">{props.view === "week" ? <Timetable {...props} /> : <MonthGrid {...props} />}</div>
      <div className="min-w-0 tablet:hidden">
        <Agenda {...props} />
      </div>
    </>
  );
}
