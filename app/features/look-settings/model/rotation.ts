import { field } from "../../../entities/session/json";

/** The repeat-avoidance windows, in minutes, as the form holds them (text while someone types). */
export type RotationForm = { readonly track: string; readonly artist: string; readonly album: string };
export type RotationKey = keyof RotationForm;

/** Which setting each field is. The names are the admin group `rotation`; the numbers live on the server. */
export const FIELDS: readonly { readonly key: RotationKey; readonly setting: string; readonly label: string; readonly hint: string }[] = [
  { key: "track", setting: "trackSeparationMinutes", label: "Same track again after (minutes)", hint: "How long a track rests before it can play again. 0 turns this rule off." },
  { key: "artist", setting: "artistSeparationMinutes", label: "Same artist again after (minutes)", hint: "How long an artist rests before another of their tracks can play. 0 turns this rule off." },
  { key: "album", setting: "albumSeparationMinutes", label: "Same album again after (minutes)", hint: "How long an album rests before another of its tracks can play. 0 turns this rule off." },
];

/** Reads the admin read of the `rotation` group. Null when it does not have the expected shape. Exported for tests. */
export function rotationFromSettings(settings: unknown): RotationForm | null {
  const values = FIELDS.map((f) => field(settings, f.setting));
  if (values.some((v) => typeof v !== "number" || !Number.isInteger(v))) return null;
  const [track, artist, album] = values.map(String) as [string, string, string];
  return { track, artist, album };
}

/** Text that is a whole number of minutes, nothing else. */
export function isWhole(text: string): boolean {
  return /^\d{1,9}$/.test(text.trim());
}

/** The keys whose text is not a whole number. */
export function badFields(form: RotationForm): readonly RotationKey[] {
  return FIELDS.map((f) => f.key).filter((key) => !isWhole(form[key]));
}

/** The request body. Only call it when `badFields` is empty. */
export function rotationBody(form: RotationForm): Record<string, number> {
  return Object.fromEntries(FIELDS.map((f) => [f.setting, Number(form[f.key].trim())]));
}

export function sameRotation(a: RotationForm, b: RotationForm): boolean {
  return a.track === b.track && a.artist === b.artist && a.album === b.album;
}
