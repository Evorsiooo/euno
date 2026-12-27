import { parseNotes, type Block, type Inline } from "./parse";

/** Longest sentence the update notice shows. A longer one is cut at a word. */
const LONGEST = 200;

const plain = (inlines: readonly Inline[]): string => inlines.map((piece) => piece.text).join("");

function firstText(block: Block): string {
  if (block.kind === "paragraph") return plain(block.inlines);
  if (block.kind === "list") return plain(block.items[0] ?? []);
  return "";
}

/** A title that is only the version number says nothing about the release. */
const onlyAVersion = (name: string): boolean => /^\s*(?:version\s+|release\s+)?v?\d+(?:\.\d+)*\s*$/i.test(name);

/**
 * One sentence saying what a release is: the first sentence of its notes, else its title. `null` when neither says
 * anything.
 */
export function releaseSentence(notes: string, name: string): string | null {
  const text = parseNotes(notes).map(firstText).find((found) => found.trim() !== "") ?? (onlyAVersion(name) ? "" : name);
  const sentence = (/^.*?[.!?](?=\s|$)/.exec(text.trim())?.[0] ?? text).trim();
  if (sentence === "") return null;
  if (sentence.length > LONGEST) return `${sentence.slice(0, LONGEST).replace(/\s+\S*$/, "")}…`;
  return /[.!?]$/.test(sentence) ? sentence : `${sentence}.`;
}
