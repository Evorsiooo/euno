import { parseNotes, type Block, type Inline } from "./parse";

/** Longest sentence the update notice shows. A longer one is cut at a word. */
const LONGEST = 200;

const plain = (inlines: readonly Inline[]): string => inlines.map((piece) => piece.text).join("");

/** The summary at the top of the notes: its first paragraph, when no list comes before it. */
function summaryText(blocks: readonly Block[]): string {
  const first = blocks.find((block) => block.kind === "paragraph" || block.kind === "list");
  return first?.kind === "paragraph" ? plain(first.inlines).trim() : "";
}

/** A title that is only the version number says nothing about the release. */
const onlyAVersion = (name: string): boolean => /^\s*(?:[a-z]+\s+)?v?\d+(?:\.\d+)*\s*$/i.test(name);

/**
 * One sentence saying what a release is: the first sentence of the summary at the top of its notes, else its title.
 * A change from the list below the summary is never used. `null` when neither says anything.
 */
export function releaseSentence(notes: string, name: string): string | null {
  const text = summaryText(parseNotes(notes)) || (onlyAVersion(name) ? "" : name);
  const sentence = (/^.*?[.!?](?=\s|$)/.exec(text.trim())?.[0] ?? text).trim();
  if (sentence === "") return null;
  if (sentence.length > LONGEST) return `${sentence.slice(0, LONGEST).replace(/\s+\S*$/, "")}…`;
  return /[.!?]$/.test(sentence) ? sentence : `${sentence}.`;
}
