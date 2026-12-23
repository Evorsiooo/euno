/**
 * The server's one logger: one JSON line per event, on every host. The detail stays in the log; a visitor is only ever
 * given the reference number of a failed request, which is in the line too (ADR 0004, decision 6).
 */
export function logError(event: string, error?: unknown, fields: Readonly<Record<string, string | number>> = {}): void {
  const detail = error instanceof Error ? error.message : typeof error === "string" ? error : undefined;
  console.error(JSON.stringify({ event, ...fields, ...(detail === undefined ? {} : { error: detail }) }));
}

/** The header that carries a failed request's reference number. */
export const REFERENCE_HEADER = "x-request-id";

/** Short enough to read out, long enough not to repeat within a log's lifetime. */
export const newReference = (): string => crypto.randomUUID().slice(0, 8);
