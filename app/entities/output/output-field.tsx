import { useSyncExternalStore } from "react";
import { SelectField } from "../../shared/ui/select";
import { chooseOutput, chosenOutput, knownOutputs, pickable, subscribeOutputs } from "./output";

/** Whether this browser can move sound from the page's audio graph to a chosen output. */
const canChoose = (): boolean => typeof AudioContext !== "undefined" && "setSinkId" in AudioContext.prototype;

/** The output picker. Shown only where the browser can move the sound and names more than one place to put it. */
export function OutputField() {
  const outputs = pickable(useSyncExternalStore(subscribeOutputs, knownOutputs, knownOutputs));
  const value = useSyncExternalStore(subscribeOutputs, chosenOutput, () => "");
  if (!canChoose() || outputs.length < 2) return null;
  const here = outputs.some((output) => output.deviceId === value) ? value : "";
  return (
    <SelectField
      label="Output"
      name="audio-output"
      value={here}
      onChange={(event) => chooseOutput(event.target.value)}
      options={[{ value: "", label: "System default" }, ...outputs.map((output) => ({ value: output.deviceId, label: output.label }))]}
    />
  );
}
