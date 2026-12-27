import { useState } from "react";
import { Button } from "../../shared/ui/button";
import { parseNotes, type Block, type Inline } from "./parse";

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

/** Text to paste somewhere else, with a button that copies it. Where the browser refuses, it can still be selected. */
export function CopyBlock({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard?.writeText(text).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  };
  return (
    <div className="flex min-w-0 flex-col items-start gap-2">
      <pre className="max-w-full min-w-0 self-stretch rounded-control border border-line bg-surface p-2 text-caption break-anywhere whitespace-pre-wrap select-all">
        <code>{text}</code>
      </pre>
      <Button variant="secondary" onClick={copy}>
        Copy
      </Button>
      <span role="status" className="sr-only">
        {copied ? "Copied." : ""}
      </span>
    </div>
  );
}

function MarkdownBlock({ block }: { block: Block }) {
  if (block.kind === "code") return <CopyBlock text={block.text} />;
  if (block.kind === "list") {
    const List = block.ordered === true ? "ol" : "ul";
    return (
      <List className={block.ordered === true ? "list-decimal pl-5" : "list-disc pl-5"} {...(block.ordered === true ? { start: block.start } : {})}>
        {block.items.map((item, index) => (
          <li key={index}>
            <Pieces inlines={item} />
          </li>
        ))}
      </List>
    );
  }
  const pieces = <Pieces inlines={block.inlines} />;
  return <p className={block.kind === "heading" ? "font-semibold" : undefined}>{pieces}</p>;
}

/** Markdown drawn as ordinary elements, so no HTML in the text is ever run. */
export function Markdown({ text }: { text: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-2 break-anywhere">
      {parseNotes(text).map((block, index) => (
        <MarkdownBlock key={index} block={block} />
      ))}
    </div>
  );
}
