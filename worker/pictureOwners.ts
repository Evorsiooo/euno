import { STATION_LOGO_OWNERS } from "../core";
import { SqlScheduleStore } from "../platform/adapters/schedule";
import type { PictureOwnerKind } from "../platform/contracts";
import type { AppServices } from "./app";

/** Whether the thing a picture is meant for exists, so no picture is kept for nothing. */
export function pictureOwnerExists(services: AppServices): (kind: PictureOwnerKind, id: string) => Promise<boolean> {
  const db = services.usage.database;
  return async (kind, id) => {
    if (kind === "station_logo") return Object.values<string>(STATION_LOGO_OWNERS).includes(id);
    if (kind === "avatar") return (await db.query("SELECT 1 AS present FROM users WHERE id = ?", [id])).rows.length > 0;
    if (kind === "show") return (await new SqlScheduleStore(db).read(null)).shows.some((show) => show.id === id);
    return (await db.query("SELECT 1 AS present FROM tracks WHERE id = ?", [id])).rows.length > 0;
  };
}
