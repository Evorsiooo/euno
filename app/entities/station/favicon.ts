import { useEffect } from "react";

const BUILT_IN = "/favicon.svg";

/** The browser tab's icon: the station's square logo (the dark one on a dark device), else Euno's own. */
export function useFavicon(logoUrl: string | null, logoDarkUrl: string | null): void {
  useEffect(() => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (link === null) return;
    // The tab bar follows the device, not the page, so the device's setting picks the picture.
    const device = window.matchMedia("(prefers-color-scheme: dark)");
    const show = () => {
      // A dark logo is used only beside a light one.
      const url = device.matches && logoUrl !== null ? (logoDarkUrl ?? logoUrl) : logoUrl;
      if (url === null) link.setAttribute("type", "image/svg+xml");
      else link.removeAttribute("type");
      link.setAttribute("href", url ?? BUILT_IN);
    };
    show();
    device.addEventListener("change", show);
    return () => device.removeEventListener("change", show);
  }, [logoUrl, logoDarkUrl]);
}
