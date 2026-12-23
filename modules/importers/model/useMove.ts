import { useEffect, useRef, useState } from "react";
import { field } from "../../../app/entities/session/json";
import { sender, type Send } from "./api";
import { migrate, type Report } from "./migrate";
import { pendingDetails } from "./pending";
import { apiBase, SourceError, sourceClient, type SourceProblem } from "./source";
import type { AddTrack } from "./tracks";

/** The state of one move from AzuraCast, and starting and stopping it. */

export interface Form {
  readonly address: string;
  readonly key: string;
  readonly station: string;
  readonly useTimeZone: boolean;
}

export type Run =
  | { readonly status: "idle" }
  | { readonly status: "problem"; readonly message: string }
  | { readonly status: "working"; readonly step: string; readonly done: number; readonly total: number }
  | { readonly status: "done"; readonly report: Report };

const PROBLEMS: Readonly<Record<SourceProblem, string>> = {
  unreachable: "Could not reach AzuraCast. Check the address, and that AzuraCast allows this site to read it (API access setting).",
  refused: "AzuraCast refused the key. Check the key and what its account may see.",
  not_found: "AzuraCast has no station by that name.",
  unexpected: "AzuraCast answered in a way this could not read.",
};

/** The admin's numbers for a move, from the module's settings. */
async function numbers(send: Send) {
  const settings = field((await send("GET", "/api/admin/settings/module-importers")).body, "settings");
  const read = (key: string) => {
    const value = field(settings, key);
    if (typeof value !== "number") throw new Error("settings not read");
    return value;
  };
  return { pageSize: read("sourcePageSize"), atOnce: read("songsAtOnce"), requestSeconds: read("requestSeconds"), downloadSeconds: read("downloadSeconds"), retries: read("retries") };
}

async function move(form: Form, base: string, add: AddTrack, signal: AbortSignal, progress: (step: string, done: number, total: number) => void): Promise<Report> {
  // The first request reads the numbers, so it cannot use them: it does not wait and try again.
  const set = await numbers(sender(signal, 0));
  const source = sourceClient({ base, key: form.key.trim(), fetch: (url, init) => fetch(url, init), signal, pageSize: set.pageSize, requestSeconds: set.requestSeconds, downloadSeconds: set.downloadSeconds });
  const station = await source.station(form.station.trim());
  return migrate(
    {
      download: (file) => source.download(form.station.trim(), file.id),
      add,
      send: sender(signal, set.retries),
      pending: pendingDetails(),
      signal,
      atOnce: set.atOnce,
      today: new Date().toISOString().slice(0, 10),
      useTimeZone: form.useTimeZone,
      progress,
    },
    station,
  );
}

export function useMove(add: AddTrack | undefined): { readonly run: Run; readonly start: (form: Form) => void; readonly stop: () => void } {
  const [run, setRun] = useState<Run>({ status: "idle" });
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);
  const start = (form: Form) => {
    const base = apiBase(form.address, window.location.protocol === "https:");
    if (base === null) return setRun({ status: "problem", message: "Enter the address of your AzuraCast, starting with https://." });
    if (add === undefined || running.current !== null) return;
    const controller = new AbortController();
    running.current = controller;
    setRun({ status: "working", step: "Reading AzuraCast", done: 0, total: 0 });
    const progress = (step: string, done: number, total: number) => setRun({ status: "working", step, done, total });
    void move(form, base, add, controller.signal, progress)
      .then(
        (report) => setRun({ status: "done", report }),
        (error: unknown) => {
          if (controller.signal.aborted) setRun({ status: "idle" });
          else setRun({ status: "problem", message: error instanceof SourceError ? PROBLEMS[error.problem] : "The move stopped. Try again: what has arrived is not sent twice." });
        },
      )
      .finally(() => {
        running.current = null;
      });
  };
  return { run, start, stop: () => running.current?.abort() };
}
