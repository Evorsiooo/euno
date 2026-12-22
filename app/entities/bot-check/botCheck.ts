import { field } from "../session/json";

/**
 * The bot check in the browser. A request is sent as usual; only when the station answers that it wants the check is the
 * provider's script loaded, the check run and the request sent again with its one-time answer. With the check off, this
 * costs nothing and no third party is contacted.
 */

const SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

type Turnstile = {
  render: (container: HTMLElement, options: Record<string, unknown>) => string;
  remove: (widgetId: string) => void;
};

declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

export type BotCheckHeaders = Readonly<Record<string, string>>;

const stopped = () => new DOMException("aborted", "AbortError");

function loadScript(signal: AbortSignal): Promise<Turnstile> {
  return new Promise((resolve, reject) => {
    if (window.turnstile !== undefined) return resolve(window.turnstile);
    const script = document.createElement("script");
    const fail = () => {
      script.remove();
      reject(signal.aborted ? stopped() : new Error("bot check unavailable"));
    };
    script.src = SCRIPT_URL;
    script.async = true;
    script.addEventListener("load", () => (window.turnstile === undefined ? fail() : resolve(window.turnstile)));
    script.addEventListener("error", fail);
    signal.addEventListener("abort", fail, { once: true });
    document.head.appendChild(script);
  });
}

/** Runs one check. The box stays invisible unless the provider needs the person to do something. */
async function solve(siteKey: string, signal: AbortSignal): Promise<string> {
  const turnstile = await loadScript(signal);
  if (signal.aborted) throw stopped();
  const box = document.createElement("div");
  // Centred, clear of the player bar at the bottom.
  box.className = "fixed inset-x-0 bottom-28 z-50 mx-auto w-fit";
  document.body.appendChild(box);
  let widget: string | null = null;
  let stop: (() => void) | null = null;
  try {
    return await new Promise<string>((resolve, reject) => {
      stop = () => reject(stopped());
      signal.addEventListener("abort", stop, { once: true });
      widget = turnstile.render(box, {
        sitekey: siteKey,
        appearance: "interaction-only",
        retry: "never",
        callback: (token: string) => resolve(token),
        "error-callback": () => reject(new Error("bot check failed")),
        "timeout-callback": () => reject(new Error("bot check not completed")),
      });
    });
  } finally {
    if (stop !== null) signal.removeEventListener("abort", stop);
    if (widget !== null) turnstile.remove(widget);
    box.remove();
  }
}

async function siteKeyOf(response: Response): Promise<string | null> {
  if (response.status !== 403) return null;
  const body: unknown = await response.clone().json().catch(() => null);
  const key = field(body, "siteKey");
  return field(body, "error", "code") === "BOT_CHECK" && typeof key === "string" ? key : null;
}

/**
 * Sends a request, and once more with the check's answer when the station asks for it. `send` sets its own time limit for
 * each try, so the time a person spends on the check is not counted against the request. `signal` is the caller leaving.
 */
export async function withBotCheck(send: (headers: BotCheckHeaders) => Promise<Response>, signal: AbortSignal, run: typeof solve = solve): Promise<Response> {
  const first = await send({});
  const siteKey = await siteKeyOf(first);
  if (siteKey === null) return first;
  return send({ "x-bot-check": await run(siteKey, signal) });
}
