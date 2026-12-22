import type { JingleFilter } from "./libraryApi";

/** What the address holds: the search, the filter and the open track. */
export function readView(search: string): { readonly q: string; readonly jingle: JingleFilter; readonly track: string | null } {
  const query = new URLSearchParams(search);
  const jingle = query.get("jingle");
  return { q: query.get("q") ?? "", jingle: jingle === "yes" || jingle === "no" ? jingle : "all", track: query.get("track") };
}

export function viewAddress(view: ReturnType<typeof readView>): string {
  const query = new URLSearchParams();
  if (view.q !== "") query.set("q", view.q);
  if (view.jingle !== "all") query.set("jingle", view.jingle);
  if (view.track !== null) query.set("track", view.track);
  const text = query.toString();
  return text === "" ? "/admin/library" : `/admin/library?${text}`;
}
