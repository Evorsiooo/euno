import { field } from "../session/json";

export type Target = { readonly id: string; readonly name: string | null; readonly usable: boolean; readonly provider: string; readonly enabled: boolean; readonly usedBytes: number; readonly softCapBytes: number };

/** Reads `GET /api/admin/storage`; null when the answer has another shape. */
export function parseTargets(body: unknown): readonly Target[] | null {
  const targets = field(body, "targets");
  if (!Array.isArray(targets)) return null;
  return targets.flatMap((item: unknown): Target[] => {
    const [id, provider, usedBytes, softCapBytes] = [field(item, "id"), field(item, "provider"), field(item, "usedBytes"), field(item, "softCapBytes")];
    if (typeof id !== "string" || typeof provider !== "string" || typeof usedBytes !== "number" || typeof softCapBytes !== "number") return [];
    const name = field(item, "name");
    return [{ id, name: typeof name === "string" ? name : null, usable: field(item, "usable") !== false, provider, usedBytes, softCapBytes, enabled: field(item, "enabled") === true }];
  });
}
