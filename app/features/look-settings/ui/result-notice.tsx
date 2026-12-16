import { Notice } from "../../../shared/ui/notice";
import type { SaveResult } from "../model/useGroup";

/** The words for the last save. Never the server's own. */
export function ResultNotice({ result }: { result: SaveResult }) {
  if (result === "saved") return <Notice tone="synced">Saved.</Notice>;
  if (result === "invalid") return <Notice tone="error">Check the details and try again.</Notice>;
  if (result === "failed") return <Notice tone="error">Could not save. Try again.</Notice>;
  return null;
}
