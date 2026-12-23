import { useEffect, useId, useState } from "react";
import { Button } from "./button";

/** What should happen to the picture when the form is saved: keep it, take it away, or use this file. */
export type PictureChoice = { readonly file: File } | "remove" | null;

function useObjectUrl(file: File | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (file === null) return setUrl(null);
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return url;
}

/** Chooses, previews or removes one picture. Nothing is sent from here: the form that holds it does that when it saves. */
export function PictureField({ label, url, choice, onChange }: { label: string; url: string | null; choice: PictureChoice; onChange: (choice: PictureChoice) => void }) {
  const id = useId();
  const chosen = useObjectUrl(choice === null || choice === "remove" ? null : choice.file);
  const shown = choice === "remove" ? null : (chosen ?? url);
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <label htmlFor={id} className="text-caption font-semibold break-anywhere text-fg">
        {label}
      </label>
      {shown === null ? null : <img src={shown} alt="" className="size-24 rounded-control border border-line object-cover" />}
      <input
        id={id}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        // The browser's own picker button, drawn like a secondary button.
        className="min-h-touch max-w-full min-w-0 text-body text-fg-muted file:mr-3 file:min-h-touch file:rounded-control file:border file:border-edge file:bg-control file:px-3.5 file:font-semibold file:text-fg hover:file:bg-control-hover"
        // Cleared each time, so choosing the same file again after removing it still counts.
        onClick={(e) => (e.currentTarget.value = "")}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file !== undefined) onChange({ file });
        }}
      />
      {shown === null ? null : (
        <Button className="self-start" onClick={() => onChange(url === null ? null : "remove")}>
          Remove picture
        </Button>
      )}
    </div>
  );
}
