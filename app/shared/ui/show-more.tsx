import { Button } from "./button";

/** Under a list that has more to read. The same words and look on every list. */
export function ShowMore({ busy, onClick, className }: { busy: boolean; onClick: () => void; className?: string }) {
  return (
    <Button variant="secondary" onClick={onClick} disabled={busy} focusableWhenDisabled className={className ?? "m-3 self-start"}>
      {busy ? "Loading" : "Show more"}
    </Button>
  );
}
