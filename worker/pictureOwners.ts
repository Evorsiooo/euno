import { SqlScheduleStore } from "../platform/adapters/schedule";
import type { PictureOwnerKind } from "../platform/contracts";
import type { AppServices } from "./app";

/** The station has one logo, under this owner id. */
export const STATION_LOGO_OWNER = "station";

/** Whether the thing a picture is meant for exists, so no picture is kept for nothing. */
export function pictureOwnerExists(services: AppServices): (kind: PictureOwnerKind, id: string) => Promise<boolean> {
  const db = services.usage.database;
  return async (kind, id) => {
    if (kind === "station_logo") return id === STATION_LOGO_OWNER;
    if (kind === "show") return (await new SqlScheduleStore(db).read()).shows.some((show) => show.id === id);
    return (await db.query("SELECT 1 AS present FROM tracks WHERE id = ?", [id])).rows.length > 0;
  };
}
