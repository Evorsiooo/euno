/**
 * Tidies the tags of a new track (ADR 0002 decision 2): stray spaces and underscores, and the labels video sites add to
 * names. Where a file carries no title, the file name is read as "Artist - Title" with any track number dropped. Pure.
 */
export interface CleanTags {
  readonly title: string;
  readonly artist: string;
  readonly album: string;
}

/** Bracketed labels that say something about a video or a download, never about the song. */
const LABEL = /\s*[([](?:official\s*(?:music\s*|lyric\s*)?(?:video|audio|visuali[sz]er)?|(?:music|lyrics?)\s*video|lyrics?|audio|hd|hq|4k|\d{3}\s*kbps)[)\]]/gi;
const TRACK_NUMBER = /^\d{1,3}(?:\s*[.)-]\s+|\s+-\s+|\.\s*)/;

const tidy = (text: string): string => {
  const spaced = text.includes(" ") ? text : text.replace(/_+/g, " ");
  return spaced.replace(/\s+/g, " ").trim();
};

const withoutLabels = (text: string): string => tidy(text.replace(LABEL, "")) || text;

function fromFileName(name: string, artist: string): { title: string; artist: string } {
  const bare = withoutLabels(tidy(name)).replace(TRACK_NUMBER, "") || name;
  const [first, ...rest] = bare.split(/\s+[-–—]\s+/);
  if (artist === "" && first !== undefined && rest.length > 0) return { artist: first, title: rest.join(" - ") };
  return { artist, title: bare };
}

/** `tags` as read from the file; `fileTitle` is the file name without its ending, used when the title is empty. */
export function cleanTags(tags: CleanTags, fileTitle: string): CleanTags {
  const artist = tidy(tags.artist);
  const album = tidy(tags.album);
  const title = tidy(tags.title);
  if (title !== "") return { title: withoutLabels(title), artist, album };
  return { ...fromFileName(fileTitle, artist), album };
}
