import { removePicture, setPicture } from "../../../entities/picture/picture";
import { field } from "../../../entities/session/json";
import type { PictureChoice } from "../../../shared/ui/picture-field";

/**
 * What to say after a show was saved, once its picture change (if any) has been sent. The show stays saved when the
 * picture does not go through, and the words say so.
 */
export async function savedMessage(answer: unknown, picture: PictureChoice): Promise<string> {
  const id = field(answer, "id");
  if (picture === null) return "Saved.";
  if (typeof id !== "string") return "Saved, but the picture was not changed.";
  const signal = new AbortController().signal;
  try {
    const outcome = picture === "remove" ? await removePicture("show", id, signal) : await setPicture("show", id, picture.file, signal);
    if (outcome === "done") return "Saved.";
    return outcome === "unusable" ? "Saved, but that file cannot be used as a picture." : "Saved, but the picture was not changed.";
  } catch {
    return "Saved, but the picture was not changed.";
  }
}
