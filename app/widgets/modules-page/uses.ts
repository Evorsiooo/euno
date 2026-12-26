/** A module's manifest said in plain words, for the line under its switch (ADR 0005, decision 4). */
import type { ModuleManifest, ModuleNeed } from "../../../modules/types";

const NEED: Readonly<Record<ModuleNeed, string>> = {
  "library.read": "see your songs, playlists and play history",
  "library.add": "add songs and playlists",
  "library.off_air": "take songs off the air",
  autodj: "change what the Auto-DJ picks",
  "listeners.refuse": "stop some visitors from listening",
  queue: "add songs to what plays next",
  voice: "bring people into live voice",
  "people.names": "see account names",
  "people.act": "act as any account, admins included",
};

/** The last word of an app route, as the part of the station it belongs to. */
const AREAS: readonly (readonly [RegExp, string])[] = [
  [/\/users/, "accounts"],
  [/\/schedule/, "the schedule"],
  [/\/(library|playlists)/, "the library"],
  [/\/settings\//, "station settings"],
  [/\/modules\//, "other modules"],
];

function screenAreas(calls: readonly string[]): string | null {
  const areas = AREAS.filter(([pattern]) => calls.some((call) => pattern.test(call))).map(([, area]) => area);
  return areas.length === 0 ? null : `reach ${areas.join(", ")} through whoever is signed in`;
}

export function usesOf({ needs, connects = [], appCalls = [] }: ModuleManifest): string {
  const hosts = connects.filter((host) => host !== "*");
  const uses = [
    ...needs.map((need) => NEED[need]),
    hosts.length === 0 ? null : `connect to ${hosts.join(" and ")}`,
    connects.includes("*") ? "connect to other websites" : null,
    screenAreas(appCalls),
  ].filter((use) => use !== null);
  return uses.length === 0 ? "Asks for nothing beyond its own data." : `Can ${uses.join("; ")}.`;
}
