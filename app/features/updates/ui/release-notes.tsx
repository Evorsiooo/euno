import { parseNotes, type Block, type Inline } from "../model/notes";

function Pieces({ inlines }: { inlines: readonly Inline[] }) {
  return inlines.map((piece, index) => {
    if (piece.kind === "link") {
      return (
        <a key={index} href={piece.href} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">
          {piece.text}
        </a>
      );
    }
    if (piece.kind === "bold") return <strong key={index}>{piece.text}</strong>;
    if (piece.kind === "code") return <code key={index}>{piece.text}</code>;
    return <span key={index}>{piece.text}</span>;
  });
}

function NoteBlock({ block }: { block: Block }) {
  if (block.kind === "list") {
    return (
      <ul className="list-disc pl-5">
        {block.items.map((item, index) => (
          <li key={index}>
            <Pieces inlines={item} />
          </li>
        ))}
      </ul>
    );
  }
  const pieces = <Pieces inlines={block.inlines} />;
  return <p className={block.kind === "heading" ? "font-semibold" : undefined}>{pieces}</p>;
}

/** Release notes from outside, drawn without any HTML from the text. */
export function ReleaseNotes({ notes }: { notes: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-2 break-anywhere">
      {parseNotes(notes).map((block, index) => (
        <NoteBlock key={index} block={block} />
      ))}
    </div>
  );
}
