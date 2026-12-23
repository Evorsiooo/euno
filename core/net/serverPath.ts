/**
 * The addresses the app itself answers, on every host; anything else is a page or a built file. `/mcp` and the OAuth
 * documents are fixed by those standards. Keep `run_worker_first` in wrangler.jsonc the same.
 */
export const isServerPath = (pathname: string): boolean => pathname === "/api" || pathname.startsWith("/api/") || pathname === "/mcp" || pathname.startsWith("/.well-known/oauth-");
