import { Notice } from "./notice";

/** The result of the last save. Only these words are shown, never the server's. */
export type SaveResult = "saved" | "invalid" | "failed" | null;

/** The words for the last save. Never the server's own. */
export function ResultNotice({ result }: { result: SaveResult }) {
  if (result === "saved") return <Notice tone="synced">Saved.</Notice>;
  if (result === "invalid") return <Notice tone="error">Check the details and try again.</Notice>;
  if (result === "failed") return <Notice tone="error">Could not save. Try again.</Notice>;
  return null;
}
