import { HOME_BLOCK_IDS, MAX_HOME_LINKS, MAX_LINK_LABEL, MAX_LINK_URL, type HomeBlockId, type HomeBlockSetting, type HomeLink } from "../../../../core";
import { field } from "../../../entities/session/json";

export type Homepage = { readonly blocks: readonly HomeBlockSetting[]; readonly links: readonly HomeLink[] };

export const BLOCK_LABELS: Readonly<Record<HomeBlockId, string>> = {
  live: "Live show banner",
  nowPlaying: "Now playing",
  upNext: "Up next",
  recent: "Recent plays",
  links: "Custom links",
};

export { MAX_HOME_LINKS, MAX_LINK_LABEL, MAX_LINK_URL };

/** Reads the admin read of the `homepage` group. Null when it does not have the expected shape. Exported for tests. */
export function homepageFromSettings(settings: unknown): Homepage | null {
  const blocks = field(settings, "blocks");
  const links = field(settings, "links");
  if (!Array.isArray(blocks) || !Array.isArray(links)) return null;
  const outBlocks: HomeBlockSetting[] = [];
  for (const item of blocks as unknown[]) {
    const id = HOME_BLOCK_IDS.find((known) => known === field(item, "id"));
    const enabled = field(item, "enabled");
    if (id === undefined || typeof enabled !== "boolean") return null;
    outBlocks.push({ id, enabled });
  }
  const outLinks: HomeLink[] = [];
  for (const item of links as unknown[]) {
    const label = field(item, "label");
    const url = field(item, "url");
    if (typeof label !== "string" || typeof url !== "string") return null;
    outLinks.push({ label, url });
  }
  return { blocks: outBlocks, links: outLinks };
}

/** Moves the block at `index` one place up (-1) or down (1). At either end it stays where it is. */
export function moveBlock(blocks: readonly HomeBlockSetting[], index: number, direction: -1 | 1): readonly HomeBlockSetting[] {
  const target = index + direction;
  const moving = blocks[index];
  const other = blocks[target];
  if (moving === undefined || other === undefined) return blocks;
  const next = [...blocks];
  next[index] = other;
  next[target] = moving;
  return next;
}

/** A link row as typed. A row with neither label nor address is an empty row and is dropped on save. */
export function linksForSave(links: readonly HomeLink[]): readonly HomeLink[] {
  return links.filter((link) => link.label.trim() !== "" || link.url.trim() !== "").map((link) => ({ label: link.label.trim(), url: link.url.trim() }));
}

/** True when every kept row has a label and a web address (http or https): what the server will accept. */
export function linksLookValid(links: readonly HomeLink[]): boolean {
  return linksForSave(links).every((link) => {
    if (link.label === "" || link.label.length > MAX_LINK_LABEL || link.url.length > MAX_LINK_URL) return false;
    try {
      const protocol = new URL(link.url).protocol;
      return protocol === "https:" || protocol === "http:";
    } catch {
      return false;
    }
  });
}

/** Takes the block at `from` and puts it where the block at `to` is, moving the ones between by one place. */
export function placeBlock<T>(blocks: readonly T[], from: number, to: number): T[] {
  const next = [...blocks];
  const [block] = next.splice(from, 1);
  if (block === undefined) return [...blocks];
  next.splice(to, 0, block);
  return next;
}
