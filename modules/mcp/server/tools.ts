/**
 * The tools an AI app sees. Each one says which right it needs and checks its arguments strictly (ADR 0004).
 * Most are one of the app's own routes, so the route's checks, limits and audit entry apply as on screen.
 */
import { z } from "zod";
import type { Permission } from "../../../platform/contracts";
import type { ModuleActor, ModuleContext } from "../../serverTypes";

export interface ToolCall {
  readonly context: ModuleContext;
  readonly actor: ModuleActor;
  readonly bindings: unknown;
  readonly origin: string;
}

export interface ToolAnswer {
  readonly text: string;
  readonly failed: boolean;
}

export interface Tool {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  /** The right it needs; with several, any one of them will do. */
  readonly scope: Permission | readonly Permission[];
  readonly input: z.ZodType<Readonly<Record<string, unknown>>>;
  readonly run: (call: ToolCall, args: Readonly<Record<string, unknown>>) => Promise<ToolAnswer>;
}

const MAX_TEXT = 60_000;

export const done = (value: unknown): ToolAnswer => {
  const text = JSON.stringify(value);
  return { text: text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}… (cut short; ask for less at once)` : text, failed: false };
};
export const failed = (text: string): ToolAnswer => ({ text, failed: true });

const WHY: Readonly<Record<number, string>> = {
  400: "Those values were not accepted.",
  403: "Not allowed.",
  404: "Not found.",
  429: "Too many requests. Wait a moment.",
};

/** Calls a route and turns its answer into the tool's. */
export async function route(call: ToolCall, method: "GET" | "POST" | "PUT", path: string, input: Readonly<Record<string, unknown>> = {}): Promise<ToolAnswer> {
  const { status, body } = await call.context.app.call(call.bindings, call.actor, { method, origin: call.origin, path, input });
  if (status < 400) return done(body);
  // A conflict says what it clashes with, which the person needs to hear.
  if (status === 409) return failed(JSON.stringify(body));
  return failed(WHY[status] ?? "That did not work. Try again later.");
}

interface Spec {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly scope: Permission | readonly Permission[];
  readonly input?: z.ZodType<Readonly<Record<string, unknown>>>;
}

export const tool = (spec: Spec, run: Tool["run"]): Tool => ({ ...spec, input: spec.input ?? z.object({}).strict(), run });

/** A tool that is one route, with the same arguments. */
export const passThrough = (spec: Spec, method: "GET" | "POST", path: string): Tool => tool(spec, (call, args) => route(call, method, path, args));
