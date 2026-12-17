import { analyzeTrack } from "../../../../../core";
import type { WorkerReply, WorkerRequest } from "./types";

/** Runs the analysis off the main thread. It only does math on the channels it was sent. */
self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  let reply: WorkerReply;
  try {
    const { sampleRate, channels, options } = event.data;
    reply = { ok: true, analysis: analyzeTrack({ sampleRate, channels }, options) };
  } catch {
    reply = { ok: false };
  }
  self.postMessage(reply);
};
