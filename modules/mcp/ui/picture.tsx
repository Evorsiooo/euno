import { useEffect, useState } from "react";
import { setPicture, type PictureOwnerKind } from "../../../app/entities/picture/picture";
import { Button } from "../../../app/shared/ui/button";
import { Heading } from "../../../app/shared/ui/heading";
import { LoadingRows } from "../../../app/shared/ui/loading";
import { PictureField, type PictureChoice } from "../../../app/shared/ui/picture-field";
import { ask, text } from "./api";

type State = "loading" | "gone" | "saved" | { readonly ownerKind: PictureOwnerKind; readonly ownerId: string; readonly label: string };

const LABELS: Readonly<Record<PictureOwnerKind, string>> = { show: "Show picture", station_logo: "Station logo", track_cover: "Song cover", avatar: "Profile picture" };

function stateOf(status: number, body: unknown): State {
  const ownerKind = text(body, "ownerKind") as PictureOwnerKind;
  if (status !== 200 || !(ownerKind in LABELS)) return "gone";
  const name = text(body, "name");
  return { ownerKind, ownerId: text(body, "ownerId"), label: name === "" ? LABELS[ownerKind] : `${LABELS[ownerKind]}: ${name}` };
}

/** The page behind the link an AI app gives when it needs a picture from this device. */
export function Picture({ code }: { code: string }) {
  const [state, setState] = useState<State>("loading");
  const [choice, setChoice] = useState<PictureChoice>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void ask(`picture?${new URLSearchParams({ code }).toString()}`, undefined, controller.signal).then(({ status, body }) => {
      if (!controller.signal.aborted) setState(stateOf(status, body));
    });
    return () => controller.abort();
  }, [code]);
  if (state === "loading") return <LoadingRows label="Loading" rows={1} />;
  const save = async (target: Exclude<State, string>, file: File) => {
    setBusy(true);
    setError(null);
    const outcome = await setPicture(target.ownerKind, target.ownerId, file, new AbortController().signal).catch(() => "failed" as const);
    setBusy(false);
    if (outcome !== "done") return setError(outcome === "unusable" ? "That file cannot be used. Choose a PNG, JPEG or WebP picture." : "Could not save the picture. Try again.");
    await ask("picture-used", { code });
    setState("saved");
  };
  return (
    <>
      <Heading level={1} size="title">
        Add a picture
      </Heading>
      {state === "gone" ? <p className="text-fg">This link no longer works. Ask the app for a new one.</p> : null}
      {state === "saved" ? <p role="status" className="text-fg">Picture saved. You can close this page.</p> : null}
      {typeof state === "string" ? null : (
        <>
          <PictureField label={state.label} url={null} choice={choice} onChange={setChoice} />
          <Button variant="primary" className="self-start" disabled={busy || choice === null || choice === "remove"} onClick={() => choice !== null && choice !== "remove" && void save(state, choice.file)}>
            Save picture
          </Button>
          {error === null ? null : <p role="status" className="font-semibold text-fg">{error}</p>}
        </>
      )}
    </>
  );
}
