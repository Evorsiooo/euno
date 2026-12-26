/**
 * `fetch` for a page on another website: paths go to the station, no cookies are sent, and file addresses the
 * station gives as paths are made whole, so they do not resolve against the other website. A request gives up after
 * `seconds()`, reading the answer included.
 */
export function stationFetch(baseUrl: string, seconds: () => number, fetchImpl?: typeof fetch): typeof fetch {
  const base = baseUrl.replace(/\/+$/, "");
  const inner: typeof fetch = fetchImpl ?? ((input, init) => fetch(input, init));
  return async (input, init) => {
    const asked = input instanceof Request ? input.url : input.toString();
    // A file address the station gave is already whole.
    const url = asked.startsWith("/") ? `${base}${asked}` : asked;
    const controller = new AbortController();
    const parent = init?.signal ?? undefined;
    const stop = (): void => controller.abort();
    if (parent?.aborted === true) stop();
    else parent?.addEventListener("abort", stop);
    const timer = setTimeout(stop, seconds() * 1_000);
    try {
      const response = await inner(url, { ...init, credentials: "omit", signal: controller.signal });
      const headers = new Headers(response.headers);
      // Read inside the time limit, so a stalled answer cannot hang the caller.
      if (response.headers.get("content-type")?.includes("json") !== true) {
        const bytes = await response.arrayBuffer();
        return new Response(bytes.byteLength === 0 ? null : bytes, { status: response.status, headers });
      }
      const text = await response.text();
      return new Response(withWholeAddresses(text, base), { status: response.status, headers });
    } finally {
      clearTimeout(timer);
      parent?.removeEventListener("abort", stop);
    }
  };
}

const ADDRESS_KEYS = new Set(["mediaUrl", "coverUrl", "artworkUrl", "logoUrl", "logoDarkUrl", "wideLogoUrl", "wideLogoDarkUrl", "url"]);

/** Rewrites every file address that starts with one `/` (not `//`) to start with the station's address. */
export function withWholeAddresses(json: string, base: string): string {
  try {
    return JSON.stringify(
      JSON.parse(json, (key: string, value: unknown) =>
        ADDRESS_KEYS.has(key) && typeof value === "string" && value.startsWith("/") && !value.startsWith("//") ? `${base}${value}` : value,
      ),
    );
  } catch {
    return json;
  }
}
