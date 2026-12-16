/**
 * A request's cancel signal with the station's time limit added. It is built by hand (an abort controller and a timer)
 * instead of `AbortSignal.any` and `AbortSignal.timeout`, which older phone browsers lack. Call `done` when the request is over
 * so the timer and the listener do not stay behind. `timedOut` tells a time-limit abort from the person leaving.
 */
export function requestLimit(parent: AbortSignal | undefined, seconds: number | undefined): { readonly signal: AbortSignal; readonly timedOut: () => boolean; readonly done: () => void } {
  const controller = new AbortController();
  let timedOut = false;
  const onParent = () => controller.abort();
  if (parent?.aborted === true) controller.abort();
  else parent?.addEventListener("abort", onParent);
  const timer =
    seconds === undefined
      ? null
      : setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, seconds * 1000);
  return {
    signal: controller.signal,
    timedOut: () => timedOut,
    done: () => {
      if (timer !== null) clearTimeout(timer);
      parent?.removeEventListener("abort", onParent);
    },
  };
}
