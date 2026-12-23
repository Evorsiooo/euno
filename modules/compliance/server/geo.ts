/**
 * Which country a request comes from, and whether listeners there are refused. Cloudflare says so on the request
 * (`request.cf.country`, developers.cloudflare.com/workers/runtime-apis/request, read 2026-12-23); elsewhere a proxy
 * may name it in a header. An unknown country is not refused.
 */
export function countryOf(request: Request, headerName: string): string | null {
  const cloudflare = (request as Request & { readonly cf?: { readonly country?: unknown } }).cf?.country;
  const named = typeof cloudflare === "string" ? cloudflare : headerName === "" ? null : safeHeader(request, headerName);
  const code = named?.trim().toUpperCase() ?? "";
  return /^[A-Z0-9]{2}$/.test(code) ? code : null;
}

function safeHeader(request: Request, name: string): string | null {
  try {
    return request.headers.get(name);
  } catch {
    // A name that is not a header name matches nothing.
    return null;
  }
}

export function isBlocked(request: Request, settings: { readonly blockedCountryCodes: string; readonly countryHeaderName: string }): boolean {
  const blocked = settings.blockedCountryCodes.toUpperCase().split(/[\s,;]+/).filter(Boolean);
  if (blocked.length === 0) return false;
  const country = countryOf(request, settings.countryHeaderName.trim());
  return country !== null && blocked.includes(country);
}
