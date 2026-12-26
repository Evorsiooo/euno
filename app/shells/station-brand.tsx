import type { ReactNode } from "react";
import type { StationSettings } from "../entities/station/station";

/** One picture, or a pair of which the style sheet shows the one for the mode on screen. */
function Picture({ light, dark, alt, className }: { light: string; dark: string | null; alt: string; className: string }) {
  if (dark === null) return <img src={light} alt={alt} className={className} />;
  return (
    <>
      <img src={light} alt={alt} className={`logo-light ${className}`} />
      <img src={dark} alt={alt} className={`logo-dark ${className}`} />
    </>
  );
}

/** Says which side of the app this is, where the menu alone would not. */
export function ShellLabel({ shell }: { shell: "public" | "studio" | "admin" }) {
  if (shell === "public") return null;
  const tone = shell === "admin" ? "bg-ink text-ink-fg" : "bg-accent text-accent-fg";
  return <span className={`self-start rounded-control px-1.5 font-sans text-caption font-semibold ${tone}`}>{shell === "admin" ? "Admin" : "Studio"}</span>;
}

/**
 * The station at the head of the menu: its wide logo alone (the name is its description), or its square logo, if it has
 * one, beside the name. The square picture is decoration, as the name says who it is.
 */
export function StationBrand({ station, label, labelled }: { station: StationSettings; label: ReactNode; labelled: boolean }) {
  const { name, logoUrl, logoDarkUrl, wideLogoUrl, wideLogoDarkUrl } = station;
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2">
      {wideLogoUrl !== null || logoUrl === null ? null : <Picture light={logoUrl} dark={logoDarkUrl} alt="" className="size-8 shrink-0 rounded-control object-contain" />}
      <div className="flex min-w-0 flex-col">
        {wideLogoUrl === null ? (
          <p className="min-w-0 font-display text-title font-bold break-anywhere">{name}</p>
        ) : (
          // Smaller above the Admin or Studio label, so the row stays as high as the page's own bar.
          <Picture light={wideLogoUrl} dark={wideLogoDarkUrl} alt={name} className={`${labelled ? "h-5" : "h-8"} max-w-full object-contain object-left`} />
        )}
        {label}
      </div>
    </div>
  );
}
