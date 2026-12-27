/** Turns the HTML of a release in GitHub's feed back into the small Markdown that Admin shows. */

const NAMED: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** One pass, so that text which looked like an entity in the original stays text. */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, entity: string) => {
    if (!entity.startsWith("#")) return NAMED[entity.toLowerCase()] ?? whole;
    const code = entity[1] === "x" || entity[1] === "X" ? Number.parseInt(entity.slice(2), 16) : Number(entity.slice(1));
    return Number.isInteger(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

const flat = (html: string): string => html.replace(/<[^<>]*>/g, "");

export function markdownFromHtml(html: string): string {
  const marked = html
    .replace(/\r?\n/g, " ")
    .replace(/<a\s[^<>]*href="(https:\/\/[^"\s<>]*)"[^<>]*>(.*?)<\/a>/gi, (_, url: string, text: string) => `[${flat(text)}](${url})`)
    .replace(/<\/?(strong|b)>/gi, "**")
    .replace(/<\/?code>/gi, "`")
    .replace(/<li[^<>]*>/gi, "\n- ")
    .replace(/<h([1-6])[^<>]*>/gi, (_, level: string) => `\n\n${"#".repeat(Number(level))} `)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|ul|ol|h[1-6]|pre|blockquote)>|<(p|ul|ol)[^<>]*>/gi, "\n\n");
  return decodeEntities(flat(marked))
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    // The items of one list sit on neighbouring lines.
    .replace(/^(- .*)\n\n(?=- )/gm, "$1\n")
    .trim();
}
