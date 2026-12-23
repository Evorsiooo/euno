import { field } from "../../../app/entities/session/json";

export type Play = {
  readonly startedAtUtcMs: number;
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  readonly durationMs: number;
  readonly isrc: string;
  readonly label: string;
  readonly listeners: number | null;
  readonly djName: string;
};

export type Sender = {
  readonly serviceName: string;
  readonly contactName: string;
  readonly streetAddress: string;
  readonly cityStateZip: string;
  readonly phone: string;
  readonly email: string;
  readonly category: string;
};

const textOf = (body: unknown, name: string): string => {
  const value = field(body, name);
  return typeof value === "string" ? value : "";
};

function playOf(value: unknown): Play | null {
  const startedAtUtcMs = field(value, "startedAtUtcMs");
  const durationMs = field(value, "durationMs");
  const listeners = field(value, "listeners");
  if (typeof startedAtUtcMs !== "number" || typeof durationMs !== "number") return null;
  return {
    startedAtUtcMs,
    durationMs,
    listeners: typeof listeners === "number" ? listeners : null,
    title: textOf(value, "title"),
    artist: textOf(value, "artist"),
    album: textOf(value, "album"),
    isrc: textOf(value, "isrc"),
    label: textOf(value, "label"),
    djName: textOf(value, "djName"),
  };
}

export function pageOf(body: unknown): { readonly plays: readonly Play[]; readonly next: number | null } | null {
  const plays = field(body, "plays");
  const next = field(body, "next");
  if (!Array.isArray(plays)) return null;
  return { plays: plays.map(playOf).filter((play): play is Play => play !== null), next: typeof next === "number" ? next : null };
}

export function infoOf(body: unknown): { readonly hours: number | null; readonly sender: Sender } | null {
  const sender = field(body, "sender");
  const hours = field(body, "hours");
  if (sender === undefined) return null;
  const names = ["serviceName", "contactName", "streetAddress", "cityStateZip", "phone", "email", "category"] as const;
  return {
    hours: typeof hours === "number" ? hours : null,
    sender: Object.fromEntries(names.map((name) => [name, textOf(sender, name)])) as Sender,
  };
}

export function rightsOf(body: unknown): { readonly blocked: boolean; readonly isrc: string; readonly label: string } | null {
  const blocked = field(body, "blocked");
  return typeof blocked === "boolean" ? { blocked, isrc: textOf(body, "isrc"), label: textOf(body, "label") } : null;
}

export type Claim = {
  readonly id: string;
  readonly receivedDay: string;
  readonly claimant: string;
  readonly about: string;
  readonly counterDay: string;
  readonly closed: boolean;
};

export function claimsOf(body: unknown): readonly Claim[] | null {
  const claims = field(body, "claims");
  if (!Array.isArray(claims)) return null;
  return claims.map((claim) => ({
    id: textOf(claim, "id"),
    receivedDay: textOf(claim, "receivedDay"),
    claimant: textOf(claim, "claimant"),
    about: textOf(claim, "about"),
    counterDay: textOf(claim, "counterDay"),
    closed: field(claim, "closed") === true,
  }));
}

export const contactOf = (body: unknown): string => textOf(body, "contact");
