import { useState, type FormEvent } from "react";
import { removePicture, setPicture, type PictureOutcome } from "../../../entities/picture/picture";
import { refreshStation, useStation } from "../../../entities/station/station";
import { Button } from "../../../shared/ui/button";
import { Notice } from "../../../shared/ui/notice";
import { PictureField, type PictureChoice } from "../../../shared/ui/picture-field";
import { useUnsavedForm } from "../../../shared/ui/unsaved";

/** The station has one logo (the server's owner id for it). */
const OWNER = "station";

const RESULT: Readonly<Record<PictureOutcome, { readonly tone: "synced" | "error"; readonly text: string }>> = {
  done: { tone: "synced", text: "Saved." },
  unusable: { tone: "error", text: "That file cannot be used as a picture." },
  failed: { tone: "error", text: "Could not save. Try again." },
};

async function send(choice: Exclude<PictureChoice, null>): Promise<PictureOutcome> {
  const signal = new AbortController().signal;
  try {
    return choice === "remove" ? await removePicture("station_logo", OWNER, signal) : await setPicture("station_logo", OWNER, choice.file, signal);
  } catch {
    return "failed";
  }
}

/** The station logo, shown beside the name in the menu (ux-spec 6.1). */
export function LogoForm() {
  const { logoUrl } = useStation();
  const [choice, setChoice] = useState<PictureChoice>(null);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<PictureOutcome | null>(null);
  useUnsavedForm(choice !== null);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (choice === null || saving) return;
    setSaving(true);
    setResult(null);
    void send(choice).then((outcome) => {
      setSaving(false);
      setResult(outcome);
      if (outcome !== "done") return;
      setChoice(null);
      refreshStation();
    });
  };
  const change = (next: PictureChoice) => {
    setResult(null);
    setChoice(next);
  };
  return (
    <form onSubmit={submit} className="flex max-w-180 min-w-0 flex-col gap-4" aria-label="Station logo">
      <PictureField label="Logo" url={logoUrl} choice={choice} onChange={change} />
      {result === null ? null : <Notice tone={RESULT[result].tone}>{RESULT[result].text}</Notice>}
      <Button type="submit" disabled={choice === null || saving} focusableWhenDisabled className="self-start">
        {saving ? "Saving" : "Save logo"}
      </Button>
    </form>
  );
}
