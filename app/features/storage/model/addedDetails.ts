/** What the "Add storage" form asks and what it sends. */
export type FieldKey = "name" | "accountId" | "endpointUrl" | "region" | "bucket" | "publicUrl" | "accessKeyId" | "secretAccessKey";
export const EMPTY: Record<FieldKey, string> = { name: "", accountId: "", endpointUrl: "", region: "", bucket: "", publicUrl: "", accessKeyId: "", secretAccessKey: "" };

export type Kind = "r2" | "s3";
export const WHERE: Record<Kind, readonly FieldKey[]> = { r2: ["name", "accountId", "bucket", "publicUrl"], s3: ["name", "endpointUrl", "region", "bucket", "publicUrl"] };
export const KEYS: readonly FieldKey[] = ["accessKeyId", "secretAccessKey"];

/** The account ID as typed, or taken out of an R2 address pasted in its place. `null` when it is neither. */
export function accountIdFrom(typed: string): string | null {
  const text = typed.trim();
  const id = /^(?:https:\/\/)?([A-Za-z0-9]+)(?:\.r2\.cloudflarestorage\.com(?:\/.*)?)?$/.exec(text)?.[1];
  return id ?? null;
}

/** What is sent to be added. Cloudflare R2 has one address shape and one region, so only the account ID is asked. */
export function addedDetails(kind: Kind, form: Readonly<Record<FieldKey, string>>): Record<string, string> | null {
  const { accountId, ...details } = form;
  if ([...WHERE[kind], ...KEYS].some((key) => form[key].trim() === "")) return null;
  if (kind === "s3") return details;
  const id = accountIdFrom(accountId);
  return id === null ? null : { ...details, endpointUrl: `https://${id}.r2.cloudflarestorage.com`, region: "auto" };
}
