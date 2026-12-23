import { useEffect, useRef, useState } from "react";
import type { Appearance } from "../model/appearance";
import { previewStyle } from "../model/previewStyle";

const STYLE_ID = "look-preview";

/**
 * Puts the draft's theme on the previewed page the way the station's own is put there, and keeps it there: that page
 * sets the saved theme again when its settings arrive. Returns how to stop.
 */
function showTheme(page: Document, theme: Appearance["themeDefault"]): () => void {
  const root = page.documentElement;
  const wanted = theme === "system" ? null : theme;
  const apply = () => {
    if (root.getAttribute("data-theme") === wanted) return;
    if (wanted === null) root.removeAttribute("data-theme");
    else root.setAttribute("data-theme", wanted);
  };
  apply();
  const watch = new MutationObserver(apply);
  watch.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
  return () => watch.disconnect();
}

/**
 * Makes the frame as tall as the page in it, so the box around it can scroll over the whole page (the frame itself
 * takes no input). It only grows: the page fills at least the frame. Returns how to stop.
 */
function fitHeight(frame: HTMLIFrameElement, page: Document): () => void {
  const watch = new ResizeObserver(() => {
    const tall = page.documentElement.scrollHeight;
    if (tall > frame.clientHeight) frame.style.height = `${tall}px`;
  });
  watch.observe(page.body);
  return () => watch.disconnect();
}

/** The public Home as visitors would see it with this draft, before it is saved (ux-spec 6.2). It can be looked at, not used. */
export function HomePreview({ look }: { look: Appearance }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [loaded, setLoaded] = useState(0);
  useEffect(() => {
    const element = frame.current;
    if (element?.contentDocument?.body === undefined || loaded === 0) return;
    return fitHeight(element, element.contentDocument);
  }, [loaded]);
  useEffect(() => {
    const page = frame.current?.contentDocument;
    if (page === null || page === undefined || loaded === 0) return;
    const style = page.getElementById(STYLE_ID) ?? page.head.appendChild(Object.assign(page.createElement("style"), { id: STYLE_ID }));
    style.textContent = previewStyle(look);
    return showTheme(page, look.themeDefault);
  }, [look, loaded]);
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <p className="text-label font-semibold text-fg">Preview of the public Home</p>
      {/* The default theme is what a visitor with no choice of their own sees, so the preview shows that. */}
      <div role="region" aria-label="Preview, scrolls" tabIndex={0} className="h-140 w-full max-w-97 overflow-y-auto rounded-control border border-line-strong bg-canvas">
        <iframe ref={frame} src="/" title="Preview of the public Home" inert tabIndex={-1} onLoad={() => setLoaded((n) => n + 1)} className="block h-full w-full" />
      </div>
    </div>
  );
}
