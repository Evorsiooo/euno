/**
 * Where the sound comes out. A browser names the outputs only once the page has had a microphone permission, so a
 * listener who never gave one is offered no choice and Euno cannot see their headphones being unplugged.
 */
export type Output = { readonly deviceId: string; readonly groupId: string; readonly label: string };

/** Something that plays sound and can be moved to another output (an audio context or an audio element). */
export type Sink = object & { readonly setSinkId?: (id: string) => Promise<unknown> };

const KEY = "euno:output";
/** Entries a browser adds beside the real devices. */
const ALIASES = ["default", "communications"];

/** The devices a person can pick from: named, and not an alias of another. */
export const pickable = (outputs: readonly Output[]): readonly Output[] => outputs.filter((output) => !ALIASES.includes(output.deviceId));

/**
 * Whether the output in use is gone: the chosen device, or else the one the system was playing to. When the browser
 * names nothing (any more), or does not say which one the system uses, that cannot be told and the answer is no.
 */
export function outputLost(before: readonly Output[], after: readonly Output[], chosen: string): boolean {
  const had = pickable(before);
  const has = pickable(after);
  if (has.length === 0) return false;
  if (had.some((output) => output.deviceId === chosen)) return !has.some((output) => output.deviceId === chosen);
  const used = before.find((output) => output.deviceId === "default")?.groupId;
  const inGroup = (list: readonly Output[]) => list.some((output) => output.groupId === used);
  return used !== undefined && used !== "" && inGroup(had) && !inGroup(has);
}

async function readOutputs(): Promise<readonly Output[]> {
  const found = await (globalThis.navigator?.mediaDevices?.enumerateDevices?.() ?? Promise.resolve([])).catch(() => []);
  return found.filter((device) => device.kind === "audiooutput" && device.label !== "").map(({ deviceId, groupId, label }) => ({ deviceId, groupId, label }));
}

function stored(): string {
  try {
    return globalThis.localStorage?.getItem(KEY) ?? "";
  } catch {
    return "";
  }
}

let chosen: string | null = null;
let known: readonly Output[] = [];
const sinks = new Set<Sink>();
const changed = new Set<() => void>();
const lost = new Set<() => void>();
let watching = false;

export const chosenOutput = (): string => (chosen ??= stored());

const move = (sink: Sink, id: string): void => {
  // Refused (the device is gone, or no permission any more): the sound stays where it was.
  void sink.setSinkId?.(id).catch(() => undefined);
};

function tell(): void {
  for (const listener of [...changed]) listener();
}

export function chooseOutput(id: string): void {
  chosen = id;
  try {
    globalThis.localStorage?.setItem(KEY, id);
  } catch {
    // Not kept: the choice still holds for this visit.
  }
  for (const sink of sinks) move(sink, id);
  tell();
}

async function look(): Promise<void> {
  const after = await readOutputs();
  // Names that vanished (a permission that ended) say nothing about the devices: keep what was known.
  if (after.length === 0) return;
  const gone = outputLost(known, after, chosenOutput());
  // The kept choice was not there before and is now: the sound goes to it.
  const back = chosenOutput() !== "" && !known.some((output) => output.deviceId === chosenOutput()) && after.some((output) => output.deviceId === chosenOutput());
  if (back) for (const sink of sinks) move(sink, chosenOutput());
  known = after;
  if (gone) {
    for (const listener of [...lost]) listener();
    // Back to the system's choice for this visit; the kept choice returns with the device on the next visit.
    chosen = "";
    for (const sink of sinks) move(sink, "");
  }
  tell();
}

function watch(): void {
  if (watching || globalThis.navigator?.mediaDevices?.addEventListener === undefined) return;
  watching = true;
  navigator.mediaDevices.addEventListener("devicechange", () => void look());
  void look();
}

/** Sends this sound to the chosen output, now and whenever it changes. Gives back the way to forget it. */
export function followOutput(sink: Sink): () => void {
  if (sink.setSinkId === undefined) return () => undefined;
  sinks.add(sink);
  if (chosenOutput() !== "") move(sink, chosenOutput());
  watch();
  return () => sinks.delete(sink);
}

/** Told when the output in use goes away (headphones pulled out): whatever is playing should pause. */
export function onOutputLost(listener: () => void): () => void {
  lost.add(listener);
  watch();
  return () => lost.delete(listener);
}

export function subscribeOutputs(listener: () => void): () => void {
  changed.add(listener);
  watch();
  // The names appear once a microphone is allowed, which fires no event of its own.
  void look();
  return () => changed.delete(listener);
}

export const knownOutputs = (): readonly Output[] => known;

/** For tests: forget everything. */
export function resetOutputsForTests(): void {
  chosen = null;
  known = [];
  sinks.clear();
  changed.clear();
  lost.clear();
  watching = false;
}
