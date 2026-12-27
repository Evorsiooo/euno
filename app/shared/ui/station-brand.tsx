/** The parts of the station's settings that say who it is. */
type Brand = { readonly name: string; readonly logoUrl: string | null; readonly logoDarkUrl: string | null; readonly wideLogoUrl: string | null; readonly wideLogoDarkUrl: string | null };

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

/**
 * The station at the head of the menu or of the public page: its wide logo alone (the name is its description), or its square logo, if it has
 * one, beside the name. The square picture is decoration, as the name says who it is.
 */
export function StationBrand({ station }: { station: Brand }) {
  const { name, logoUrl, logoDarkUrl, wideLogoUrl, wideLogoDarkUrl } = station;
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2">
      {wideLogoUrl !== null || logoUrl === null ? null : <Picture light={logoUrl} dark={logoDarkUrl} alt="" className="size-8 shrink-0 rounded-control object-contain" />}
      <div className="flex min-w-0 flex-col">
        {wideLogoUrl === null ? (
          <p className="min-w-0 font-display text-title font-bold break-anywhere">{name}</p>
        ) : (
          <Picture light={wideLogoUrl} dark={wideLogoDarkUrl} alt={name} className="h-8 max-w-full object-contain object-left" />
        )}
      </div>
    </div>
  );
}
