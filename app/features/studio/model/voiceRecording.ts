/**
 * Records what the DJ's voice sends (the microphone and the jingle pads) for the show's replay, in short files that each
 * play on their own, and sends them straight to storage one after the other. A muted microphone records silence.
 * Nothing here may disturb the show: every failure only loses that file.
 */
import { field } from "../../../entities/session/json";
import { send as sendRequest } from "../../../entities/http/send";
import { screenTimings } from "../../../entities/station/timings";

type Recording = { readonly replayId: string; readonly segmentSeconds: number; readonly bitsPerSecond: number };
/** One finished file: when it began, on this browser's clock, and how long it is. */
type Segment = { readonly data: Blob; readonly startedMs: number; readonly durationMs: number };

/** AAC first, which every browser plays; then WebM. */
const PREFERRED = ["audio/mp4;codecs=mp4a.40.2", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"];
/** A file that will not send is tried this often, then given up. */
export type RecorderDeps = {
  readonly channelId: string;
  readonly send?: typeof sendRequest;
  readonly put?: (url: string, data: Blob, contentType: string) => Promise<boolean>;
  readonly recorder?: (track: MediaStreamTrack, bitsPerSecond: number) => MediaRecorder | null;
  readonly now?: () => number;
  readonly wait?: (ms: number) => Promise<void>;
};

function browserRecorder(track: MediaStreamTrack, bitsPerSecond: number): MediaRecorder | null {
  if (typeof MediaRecorder === "undefined") return null;
  const mimeType = PREFERRED.find((type) => MediaRecorder.isTypeSupported(type));
  try {
    return new MediaRecorder(new MediaStream([track]), { ...(mimeType === undefined ? {} : { mimeType }), audioBitsPerSecond: bitsPerSecond });
  } catch {
    return null;
  }
}

async function putFile(url: string, data: Blob, contentType: string): Promise<boolean> {
  // Straight to storage, not to this station: no session goes with it.
  const response = await fetch(url, { method: "PUT", headers: { "content-type": contentType, "if-none-match": "*" }, body: data, signal: AbortSignal.timeout(screenTimings().recordRequestMs) });
  return response.ok;
}

function recordingFrom(body: unknown): Recording | null {
  const replayId = field(body, "replayId");
  const segmentSeconds = field(body, "segmentSeconds");
  const bitsPerSecond = field(body, "bitsPerSecond");
  return typeof replayId === "string" && typeof segmentSeconds === "number" && segmentSeconds > 0 && typeof bitsPerSecond === "number" ? { replayId, segmentSeconds, bitsPerSecond } : null;
}

export function createVoiceRecording(deps: RecorderDeps) {
  const { channelId, send = sendRequest, put = putFile, recorder = browserRecorder, now = () => performance.now(), wait = (ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)) } = deps;
  /** Which recording is wanted: a later start or a stop makes the earlier one stale. */
  let wanted = 0;
  let current: MediaRecorder | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  /** Files are sent one after the other, so a slow line is never sent everything at once. */
  let sending = Promise.resolve();

  const call = (method: "GET" | "POST", path: string, body: unknown) => send(method, path, body, AbortSignal.timeout(screenTimings().recordRequestMs)).catch(() => null);

  /** True when there is nothing more to try: sent, or the station will not take it. */
  async function attempt(replayId: string, segment: Segment): Promise<boolean> {
    const contentType = segment.data.type.split(";")[0] ?? "";
    const link = await call("POST", "/api/studio/replays/voice/upload", { channelId, replayId, bytes: segment.data.size, contentType });
    if (link === null || link.status >= 500 || link.status === 429) return false;
    const uploadId = field(link.body, "uploadId");
    const uploadUrl = field(link.body, "uploadUrl");
    if (link.status !== 200 || typeof uploadId !== "string" || typeof uploadUrl !== "string") return true;
    if (!(await put(uploadUrl, segment.data, contentType).catch(() => false))) return false;
    const done = await call("POST", "/api/studio/replays/voice/finish", { channelId, replayId, uploadId, agoMs: Math.round(now() - segment.startedMs), durationMs: Math.max(1, Math.round(segment.durationMs)) });
    return done !== null && done.status < 500 && done.status !== 429;
  }

  async function upload(replayId: string, segment: Segment): Promise<void> {
    for (let tried = 1; !(await attempt(replayId, segment)) && tried < screenTimings().recordTries; tried += 1) await wait(screenTimings().recordRetryMs * tried);
  }

  /** Records one file; the next begins before this one ends, so nothing is lost between them. */
  function record(mine: number, track: MediaStreamTrack, show: Recording): void {
    const made = recorder(track, show.bitsPerSecond);
    if (made === null) return;
    const chunks: Blob[] = [];
    const startedMs = now();
    made.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    };
    made.onstop = () => {
      if (chunks.length === 0) return;
      const segment = { data: new Blob(chunks, { type: made.mimeType || chunks[0]!.type }), startedMs, durationMs: now() - startedMs };
      sending = sending.then(() => upload(show.replayId, segment)).catch(() => undefined);
    };
    try {
      made.start();
    } catch {
      return;
    }
    current = made;
    timer = setTimeout(() => {
      if (mine !== wanted) return;
      record(mine, track, show);
      if (made.state !== "inactive") made.stop();
    }, show.segmentSeconds * 1_000);
  }

  const stop = (): void => {
    wanted += 1;
    if (timer !== null) clearTimeout(timer);
    timer = null;
    if (current !== null && current.state !== "inactive") current.stop();
    current = null;
  };

  return {
    stop,
    /** Asks the station whether this show is recorded, then records `track` until `stop`. */
    async start(track: MediaStreamTrack): Promise<void> {
      stop();
      const mine = wanted;
      for (let tried = 1; tried <= screenTimings().recordTries && mine === wanted; tried += 1) {
        const reply = await call("GET", `/api/studio/replays/voice?channelId=${encodeURIComponent(channelId)}`, undefined);
        if (reply?.status === 200) {
          const show = recordingFrom(reply.body);
          if (show !== null && mine === wanted) record(mine, track, show);
          return;
        }
        await wait(screenTimings().recordRetryMs * tried);
      }
    },
  };
}
