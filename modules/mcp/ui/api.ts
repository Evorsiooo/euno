import { field } from "../../../app/entities/session/json";
import { sessionFetch } from "../../../app/entities/session/sessionFetch";

export const PREFIX = "/api/modules/mcp";

export type Reply = { readonly status: number; readonly body: unknown };

/** One call to the module. Status 0 means no answer. */
export async function ask(path: string, body?: unknown, signal?: AbortSignal): Promise<Reply> {
  try {
    const init: RequestInit = body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
    const response = await sessionFetch(`${PREFIX}/${path}`, { ...init, credentials: "same-origin", ...(signal === undefined ? {} : { signal }) });
    return { status: response.status, body: await response.json().catch(() => null) };
  } catch {
    return { status: 0, body: null };
  }
}

export const text = (body: unknown, name: string): string => {
  const value = field(body, name);
  return typeof value === "string" ? value : "";
};
