import type { ReplaySummary } from "../model/replayData";
import { lengthText } from "../model/replayPlayer";

export const titleOf = (replay: ReplaySummary): string => (replay.title === "" ? "Untitled show" : replay.title);

const dateText = (ms: number): string => new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" }).format(ms);

/** "Sam · Tue, 22 Dec 2026". */
export const byLine = (replay: ReplaySummary): string => [replay.hostName, dateText(replay.startedAtUtcMs)].filter((part) => part !== "").join(" · ");

export { lengthText };
