/** The title, version and notes of RELEASE_NOTES.md, or `null` when its first line is not a release's title. */
export function releaseFrom(text: string): { readonly title: string; readonly version: string; readonly notes: string } | null;
