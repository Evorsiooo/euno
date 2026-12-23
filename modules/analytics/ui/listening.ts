import { send } from "../../../app/entities/http/send";
import { field } from "../../../app/entities/session/json";
import { areaOf, offsetHours } from "../areas";
import { analyticsManifest } from "../manifest";

const PATH = analyticsManifest.apiPrefix;

/** A time zone and offset read from this device, never an address. */
function place() {
  return { area: areaOf(Intl.DateTimeFormat().resolvedOptions().timeZone), offsetHours: offsetHours(new Date().getTimezoneOffset()) };
}

const periodOf = (body: unknown): number | null => {
  const seconds = field(body, "seconds");
  return typeof seconds === "number" && seconds > 0 ? seconds : null;
};

/**
 * Sends "someone is listening" once per period while `heard` says sound is coming out. The first one waits a random part
 * of a period, so that short and long visits are counted fairly and listeners do not all report at once.
 */
export function startListening(heard: () => boolean): () => void {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let period = 0;
  let due = 0;
  const wait = () => {
    timer = setTimeout(tick, Math.max(0, due - performance.now()));
  };
  const tick = () => {
    if (heard()) {
      send("POST", `${PATH}/listening`, place(), controller.signal).then(
        (reply) => {
          period = periodOf(reply?.body) ?? period;
        },
        () => undefined,
      );
    }
    // A device that slept sends one signal on waking, not one for each period it missed.
    due = Math.max(due + period * 1_000, performance.now() + 1_000);
    wait();
  };
  send("GET", `${PATH}/period`, undefined, controller.signal).then(
    (reply) => {
      const seconds = periodOf(reply?.body);
      if (seconds === null || controller.signal.aborted) return;
      period = seconds;
      due = performance.now() + Math.random() * period * 1_000;
      wait();
    },
    () => undefined,
  );
  return () => {
    controller.abort();
    clearTimeout(timer);
  };
}
