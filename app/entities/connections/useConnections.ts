import { useCallback, useEffect, useRef, useState } from "react";
import { send } from "../http/send";
import { field } from "../session/json";

export type ConnectionField = { readonly name: string; readonly label: string; readonly hint?: string; readonly secret: boolean; readonly optional: boolean; readonly value: string; readonly set: boolean };
export type Connection = { readonly id: string; readonly title: string; readonly about: string; readonly sensitive: boolean; readonly configured: boolean; readonly readable: boolean; readonly fields: readonly ConnectionField[] };
export type ConnectionsLoad = { readonly status: "loading" } | { readonly status: "error" } | { readonly status: "ready"; readonly connections: readonly Connection[] };
export type ConnectionResult = null | "saved" | "invalid" | "password" | "failed";

const text = (value: unknown): string => (typeof value === "string" ? value : "");

function parseField(item: unknown): ConnectionField {
  const hint = text(field(item, "hint"));
  return { name: text(field(item, "name")), label: text(field(item, "label")), secret: field(item, "secret") === true, optional: field(item, "optional") === true, value: text(field(item, "value")), set: field(item, "set") === true, ...(hint === "" ? {} : { hint }) };
}

function parse(body: unknown): readonly Connection[] | null {
  const list = field(body, "connections");
  if (!Array.isArray(list)) return null;
  return list.map((item: unknown): Connection => {
    const fields = field(item, "fields");
    return { id: text(field(item, "id")), title: text(field(item, "title")), about: text(field(item, "about")), sensitive: field(item, "sensitive") === true, configured: field(item, "configured") === true, readable: field(item, "readable") !== false, fields: Array.isArray(fields) ? fields.map(parseField) : [] };
  });
}

/** The outside services set up on the website. */
export function useConnections() {
  const [load, setLoad] = useState<ConnectionsLoad>({ status: "loading" });
  const [round, setRound] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    send("GET", "/api/admin/connections", undefined, controller.signal)
      .then((reply) => {
        const connections = reply?.status === 200 ? parse(reply.body) : null;
        setLoad(connections === null ? { status: "error" } : { status: "ready", connections });
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [round]);
  const reload = useCallback(() => {
    setLoad((current) => (current.status === "error" ? { status: "loading" } : current));
    setRound((n) => n + 1);
  }, []);
  return { load, reload };
}

const resultOf = (status: number): Exclude<ConnectionResult, null> => (status === 200 ? "saved" : status === 400 ? "invalid" : status === 403 ? "password" : "failed");

/** One change to a service at a time. Leaving the page cancels a running request. */
export function useConnectionWrite(onDone: () => void) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ConnectionResult>(null);
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);
  const write = useCallback(
    async (action: "save" | "remove", body: unknown): Promise<Exclude<ConnectionResult, null>> => {
      const controller = new AbortController();
      running.current = controller;
      setBusy(true);
      setResult(null);
      const reply = await send("POST", `/api/admin/connections/${action}`, body, controller.signal).catch(() => null);
      if (controller.signal.aborted) return "failed";
      setBusy(false);
      const next: Exclude<ConnectionResult, null> = reply === null ? "failed" : resultOf(reply.status);
      setResult(next);
      if (next === "saved") onDone();
      return next;
    },
    [onDone],
  );
  return { busy, result, write, clear: useCallback(() => setResult(null), []) };
}
