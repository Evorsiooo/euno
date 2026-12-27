import { useEffect, useId, useRef, useState } from "react";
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
export function PictureField({ label, url, choice, onChange, wide = false, backdrop }: { wide?: boolean; backdrop?: string; label: string; url: string | null; choice: PictureChoice; onChange: (choice: PictureChoice) => void }) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const chosen = useObjectUrl(choice === null || choice === "remove" ? null : choice.file);
  const shown = choice === "remove" ? null : (chosen ?? url);
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <label htmlFor={id} className="text-caption font-semibold break-anywhere text-fg">
        {label}
      </label>
      {shown === null ? null : (
        // A file that is no picture draws nothing rather than a broken one.
        <img key={shown} src={shown} alt="" style={{ background: backdrop }} onError={(e) => (e.currentTarget.hidden = true)} className={wide ? "h-24 w-full max-w-60 rounded-control border border-line object-contain" : "size-24 rounded-control border border-line object-cover"} />
      )}
      {/* The browser's own picker button cannot be drawn like the others everywhere, so ours opens it. */}
      <input
        ref={input}
        id={id}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        hidden
        // Cleared each time, so choosing the same file again after removing it still counts.
        onClick={(e) => (e.currentTarget.value = "")}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file !== undefined) onChange({ file });
        }}
      />
      <Button className="self-start" aria-label={`${shown === null ? "Choose picture" : "Change picture"}: ${label}`} onClick={() => input.current?.click()}>
        {shown === null ? "Choose picture" : "Change picture"}
      </Button>
      {shown === null ? null : (
        <Button className="self-start" aria-label={`Remove picture: ${label}`} onClick={() => onChange(url === null ? null : "remove")}>
          Remove picture
        </Button>
      )}
    </div>
  );
}
