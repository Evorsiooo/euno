import { safeLink } from "./safeLink";

/**
 * Markdown the app shows: release notes (untrusted) and the guides of docs/setup.md. It is read into a small set of blocks and pieces that the screen draws as
 * ordinary elements, so no HTML in the text is ever run: it shows as plain characters. Only headings, lists,
 * paragraphs, fenced code, bold, code and `https` links are understood; everything else stays as typed.
 */
export type Inline =
  | { readonly kind: "text" | "bold" | "code"; readonly text: string }
  | { readonly kind: "link"; readonly text: string; readonly href: string };

export type Block =
  | { readonly kind: "heading" | "paragraph"; readonly inlines: readonly Inline[] }
  | { readonly kind: "list"; readonly ordered?: true; readonly start?: number; readonly items: readonly (readonly Inline[])[] }
  | { readonly kind: "code"; readonly text: string };

// Each part has a fixed longest length and excludes its own delimiter, so a hostile line cannot make matching slow.
const PIECE = /\[([^\][]{1,300})\]\(([^()\s]{1,2000})\)|\*\*([^*]{1,500})\*\*|`([^`]{1,500})`|(https:\/\/[^\s<>()[\]]{0,1999}[^\s<>()[\].,;:!?])/g;

/** One match of `PIECE` as a piece to draw. A link whose address is not `https` stays as typed. */
function pieceOf(match: RegExpMatchArray): Inline {
  const [whole, label, address, bold, code, bare] = match;
  if (bold !== undefined) return { kind: "bold", text: bold };
  if (code !== undefined) return { kind: "code", text: code };
  const href = safeLink(address ?? bare);
  return href === null ? { kind: "text", text: whole } : { kind: "link", text: label ?? whole, href };
}

export function inlinesOf(line: string): readonly Inline[] {
  const out: Inline[] = [];
  let from = 0;
  for (const match of line.matchAll(PIECE)) {
    if (match.index > from) out.push({ kind: "text", text: line.slice(from, match.index) });
    out.push(pieceOf(match));
    from = match.index + match[0].length;
  }
  if (from < line.length) out.push({ kind: "text", text: line.slice(from) });
  return out;
}

const HEADING = /^#{1,6}\s+/;
const BULLET = /^\s*(?:[-*+]|\d{1,3}\.)\s+/;

/** Removes HTML comments (GitHub adds them to generated notes). */
function withoutComments(text: string): string {
  return text.split("<!--").reduce((kept, part) => {
    const end = part.indexOf("-->");
    return end === -1 ? kept : kept + part.slice(end + 3);
  });
}

type LineKind = "blank" | "heading" | "bullet" | "text";

function kindOf(line: string): LineKind {
  if (line.trim() === "") return "blank";
  if (HEADING.test(line)) return "heading";
  return BULLET.test(line) ? "bullet" : "text";
}

const FENCE = /^\s*```/;
const NUMBERED = /^\s*(\d{1,3})\.\s+/;

export function parseNotes(notes: string): readonly Block[] {
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  let items: (readonly Inline[])[] = [];
  let first: number | null = null;
  let code: string[] | null = null;
  const endParagraph = () => {
    if (paragraph.length > 0) blocks.push({ kind: "paragraph", inlines: inlinesOf(paragraph.join(" ")) });
    paragraph = [];
  };
  const endList = () => {
    if (items.length > 0) blocks.push({ kind: "list", ...(first === null ? {} : { ordered: true as const, start: first }), items });
    items = [];
  };
  const read = (line: string) => {
    const kind = kindOf(line);
    if (kind !== "bullet") endList();
    if (kind !== "text") endParagraph();
    if (kind === "heading") blocks.push({ kind: "heading", inlines: inlinesOf(line.replace(HEADING, "")) });
    if (kind === "bullet") {
      if (items.length === 0) first = NUMBERED.test(line) ? Number(NUMBERED.exec(line)![1]) : null;
      items.push(inlinesOf(line.replace(BULLET, "")));
    }
    if (kind === "text") paragraph.push(line.trim());
  };
  for (const line of withoutComments(notes).split(/\r?\n/)) {
    if (FENCE.test(line)) {
      if (code === null) {
        endList();
        endParagraph();
        code = [];
      } else {
        blocks.push({ kind: "code", text: code.join("\n") });
        code = null;
      }
    } else if (code !== null) code.push(line);
    else read(line);
  }
  if (code !== null) blocks.push({ kind: "code", text: code.join("\n") });
  endList();
  endParagraph();
  return blocks;
}
