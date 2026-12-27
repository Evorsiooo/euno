/** The guides are sections of docs/setup.md, so the repository and the app say the same thing from one file. */
import setup from "../../../docs/setup.md?raw";

/** The address the guide writes where the reader's own station goes. */
const EXAMPLE = "https://your-site.example";

/** The text under `## title`, up to the next section. Empty when there is no such section. */
export function sectionOf(markdown: string, title: string): string {
  const lines = markdown.split(/\r?\n/);
  const from = lines.indexOf(`## ${title}`);
  if (from === -1) return "";
  const rest = lines.slice(from + 1);
  const to = rest.findIndex((line) => line.startsWith("## "));
  return (to === -1 ? rest : rest.slice(0, to)).join("\n").trim();
}

/** A section of the setup guide with the reader's own address in it. */
export function guideText(title: string, origin: string): string {
  return sectionOf(setup, title).replaceAll(EXAMPLE, origin);
}
