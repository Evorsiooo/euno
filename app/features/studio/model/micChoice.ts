/** What Audio check saves in this browser: which input, and whether it carries speech or music. */
export type MicChoice = { readonly deviceId: string | null; readonly music: boolean };

const KEY = "euno:microphone";

export function readMicChoice(): MicChoice {
  try {
    const saved = JSON.parse(window.localStorage.getItem(KEY) ?? "{}") as Partial<MicChoice>;
    return { deviceId: typeof saved.deviceId === "string" ? saved.deviceId : null, music: saved.music === true };
  } catch {
    return { deviceId: null, music: false };
  }
}

export function saveMicChoice(choice: MicChoice): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(choice));
  } catch {
    // Storage blocked: the choice lasts only while this page is open.
  }
}

/** Music or a line input is sent untouched; speech gets the browser's echo cancelling, noise removal and level control. */
export function micConstraints({ deviceId, music }: MicChoice): MediaStreamConstraints {
  return {
    audio: {
      // `exact`: Chromium ignores a merely preferred input and opens the default one.
      ...(deviceId === null ? {} : { deviceId: { exact: deviceId } }),
      echoCancellation: !music,
      noiseSuppression: !music,
      autoGainControl: !music,
    },
  };
}

/** Opens the chosen input, or the default one when the chosen one is no longer there. */
export async function openInput(choice: MicChoice, media: Pick<MediaDevices, "getUserMedia"> = navigator.mediaDevices): Promise<MediaStream> {
  try {
    return await media.getUserMedia(micConstraints(choice));
  } catch (error) {
    const gone = error instanceof Error && (error.name === "OverconstrainedError" || error.name === "NotFoundError");
    if (choice.deviceId === null || !gone) throw error;
    return media.getUserMedia(micConstraints({ ...choice, deviceId: null }));
  }
}
