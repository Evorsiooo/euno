import { Icon } from "./icons";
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

/** The same words as one line, for the save bar, which keeps one height whether it holds them or the buttons. */
export function ResultLine({ result }: { result: SaveResult }) {
  if (result === null) return null;
  const saved = result === "saved";
  return (
    <p role={saved ? "status" : "alert"} className="flex min-w-0 items-center gap-2 font-semibold break-anywhere">
      <Icon name={saved ? "synced" : "error"} className={saved ? "size-5 shrink-0 text-synced" : "size-5 shrink-0 text-error"} />
      {saved ? "Saved." : result === "invalid" ? "Check the details and try again." : "Could not save. Try again."}
    </p>
  );
}
