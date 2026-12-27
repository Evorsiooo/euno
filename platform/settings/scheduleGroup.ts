import { defineGroup, int } from "./fields";

/**
 * The schedule (Phase 4 step 3): how long and how many shows may be, how far ahead the overlap check looks, how many
 * days the public schedule shows and how often a save retries when another admin saved at the same moment. UNVALIDATED
 * starting values. The overlap check needs a horizon of at least a year to see both clock changes of a zone.
 */
export const SCHEDULE_GROUP = defineGroup(
  "schedule",
  "admin",
  {
    maxShows: int(500, 1, 5_000),
    maxTitleLength: int(120, 10, 500),
    maxDescriptionLength: int(1_000, 0, 5_000),
    maxDjsPerShow: int(8, 1, 50),
    maxSkipDates: int(200, 0, 2_000),
    minDurationMinutes: int(1, 1, 1_440),
    maxDurationMinutes: int(1_440, 1, 2_880),
    conflictCheckDays: int(400, 14, 1_100),
    publicWindowDays: int(8, 1, 60),
    publicMaxShows: int(300, 10, 2_000),
    saveAttempts: int(4, 1, 20),
    /** How long before and after their show a DJ or Music manager may be on air (never into somebody else's show). */
    earlyStartMinutes: int(15, 0, 180),
    lateFinishMinutes: int(15, 0, 180),
    /** How long before a show ends its DJ is told on the Live page. */
    endWarningMinutes: int(5, 0, 60),
  },
  (v) => v.minDurationMinutes <= v.maxDurationMinutes,
);
