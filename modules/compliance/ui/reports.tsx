/** The Modules page part: a play report for a period, and the US webcasting play limits (ux-spec 9.3). */
import { useRef, useState } from "react";
import { send } from "../../../app/entities/http/send";
import { Button } from "../../../app/shared/ui/button";
import { ConfirmDialog } from "../../../app/shared/ui/dialog";
import { TextField } from "../../../app/shared/ui/field";
import { Notice } from "../../../app/shared/ui/notice";
import { SelectField } from "../../../app/shared/ui/select";
import type { ModuleSlotProps } from "../../clientTypes";
import { complianceManifest } from "../manifest";
import { athFile, csvFile, jsonFile, soundExchangeFile, tsvFile, type Period } from "./formats";
import { infoOf, pageOf, type Play, type Sender } from "./parse";
import { ResultNotice } from "../../../app/shared/ui/result-notice";

const API = complianceManifest.apiPrefix;
const FORMATS = [
  { value: "csv", label: "Spreadsheet (CSV)" },
  { value: "soundexchange", label: "SoundExchange (US)" },
  { value: "tsv", label: "Tab-separated (TSV)" },
  { value: "json", label: "JSON" },
  { value: "ath", label: "Listening hours total (CSV)" },
];

const iso = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
/** Midnight of the chosen day where the person is; `after` adds a day. */
const midnight = (day: string, after = 0) => {
  const [year = 0, month = 1, date = 1] = day.split("-").map(Number);
  return new Date(year, month - 1, date + after).getTime();
};

function lastMonth(): { from: string; to: string } {
  const now = new Date();
  return { from: iso(new Date(now.getFullYear(), now.getMonth() - 1, 1)), to: iso(new Date(now.getFullYear(), now.getMonth(), 0)) };
}

function save(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

type Result = "tooLong" | "failed" | "nothing" | { readonly plays: number; readonly hours: number | null };

/** Reads the period page by page, then writes the file here, so the server is never asked for much at once. */
async function download(format: string, from: string, to: string, signal: AbortSignal): Promise<Result> {
  const fromMs = midnight(from);
  const toMs = midnight(to, 1);
  const about = await send("GET", `${API}/report-info?from=${fromMs}&to=${toMs}`, undefined, signal);
  if (about?.status === 400) return "tooLong";
  const info = about?.status === 200 ? infoOf(about.body) : null;
  if (info === null) return "failed";
  const plays = await allPlays(fromMs, toMs, signal);
  if (plays === null) return "failed";
  if (plays.length === 0) return "nothing";
  const period = { fromMs, toMs, madeAtMs: Date.now() };
  const [ending, text] = format === "ath" ? ["-listening-hours.csv", athFile(info.hours, period)] : fileOf(format, plays, info.sender, period);
  save(`plays-${from}-to-${to}${ending}`, text);
  return { plays: plays.length, hours: info.hours };
}

/** Oldest first; null when a page could not be read. */
async function allPlays(fromMs: number, toMs: number, signal: AbortSignal): Promise<readonly Play[] | null> {
  const plays: Play[] = [];
  for (let before: number | null = toMs; before !== null; ) {
    const reply: Awaited<ReturnType<typeof send>> = await send("GET", `${API}/plays?from=${fromMs}&to=${before}`, undefined, signal);
    const page = reply?.status === 200 ? pageOf(reply.body) : null;
    if (page === null) return null;
    plays.push(...page.plays);
    before = page.next;
  }
  return plays.reverse();
}

function fileOf(format: string, plays: readonly Play[], sender: Sender, period: Period): readonly [string, string] {
  if (format === "soundexchange") return ["-soundexchange.txt", soundExchangeFile(plays, sender, period)];
  if (format === "tsv") return [".tsv", tsvFile(plays)];
  if (format === "json") return [".json", jsonFile(plays)];
  return [".csv", csvFile(plays)];
}

function Report() {
  const [days, setDays] = useState(lastMonth);
  const [format, setFormat] = useState("csv");
  const [result, setResult] = useState<Result | "working" | null>(null);
  const request = useRef<AbortController | null>(null);
  const backwards = days.from !== "" && days.to !== "" && days.to < days.from;
  const change = (part: Partial<typeof days>) => {
    request.current?.abort();
    setResult(null);
    setDays((old) => ({ ...old, ...part }));
  };
  const run = () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setResult("working");
    download(format, days.from, days.to, controller.signal).then(setResult, () => undefined);
  };
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <h3 className="text-title font-semibold">Play reports</h3>
      <div className="grid min-w-0 grid-cols-1 items-start gap-3 tablet:grid-cols-3">
        <TextField label="From" type="date" value={days.from} onChange={(e) => change({ from: e.target.value })} />
        <TextField label="To" type="date" value={days.to} onChange={(e) => change({ to: e.target.value })} {...(backwards ? { error: "Pick a day on or after the start." } : {})} />
        <SelectField label="File" options={FORMATS} value={format} onChange={(e) => (setFormat(e.target.value), setResult(null))} />
      </div>
      {format === "soundexchange" ? (
        <p className="text-caption text-fg-muted">
          Fill in your name and address in the settings above first. Listeners from every country are counted, and letters outside plain English are simplified.
          Check SoundExchange's current instructions before you send it.
        </p>
      ) : null}
      <div>
        <Button disabled={result === "working" || backwards || days.from === "" || days.to === ""} onClick={run}>
          {result === "working" ? "Preparing…" : "Download report"}
        </Button>
      </div>
      {result === null || result === "working" ? null : <Outcome result={result} />}
    </div>
  );
}

function Outcome({ result }: { result: Result }) {
  if (result === "failed") return <Notice tone="error">Could not make the report. Try again.</Notice>;
  if (result === "tooLong") return <Notice tone="warn">That period is too long for one report. Pick a shorter one.</Notice>;
  if (result === "nothing") return <Notice tone="info">Nothing was played in this period.</Notice>;
  return (
    <Notice tone="info">
      {`${result.plays.toLocaleString()} ${result.plays === 1 ? "play" : "plays"}`}
      {result.hours === null ? "" : `, ${result.hours.toLocaleString(undefined, { maximumFractionDigits: 1 })} listening hours in total`}. Listener counts only go back as far as
      Listener figures keeps them.
    </Notice>
  );
}

function UsLimits({ onSaved }: { onSaved: (() => void) | undefined }) {
  const [asking, setAsking] = useState(false);
  const [result, setResult] = useState<"saved" | "failed" | null>(null);
  const apply = async () => {
    setAsking(false);
    const reply = await send("POST", `${API}/us-limits`, {}, new AbortController().signal);
    const ok = reply?.status === 200;
    setResult(ok ? "saved" : "failed");
    if (ok) onSaved?.();
  };
  return (
    <div className="flex min-w-0 flex-col items-start gap-2">
      <h3 className="text-title font-semibold">Play limits</h3>
      <p className="text-caption text-fg-muted">
        The limits above apply to what the Auto-DJ picks, not to what a DJ plays or listeners request. US internet radio under the statutory licence allows, in 3 hours, at most 3 songs from one
        album (2 in a row) and 4 by one artist (3 in a row). Source: 17 U.S.C. 114(j)(13), read December 2026.
      </p>
      <Button onClick={() => setAsking(true)}>Use the US limits</Button>
      {result === null ? null : result === "saved" ? <ResultNotice result="saved" /> : <Notice tone="error">{"That did not work. Try again."}</Notice>}
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title="Use the US play limits?"
        description="This replaces your five limit settings above."
        confirmLabel="Use US limits"
        cancelLabel="Keep my limits"
        tone="primary"
        onConfirm={() => void apply()}
      />
    </div>
  );
}

export function LegalReports({ onSettingsChanged }: ModuleSlotProps) {
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <UsLimits onSaved={onSettingsChanged} />
      <Report />
    </div>
  );
}
