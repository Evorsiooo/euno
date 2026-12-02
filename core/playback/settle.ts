/**
 * Brings the state in line with the schedule and the current time.
 *
 * This runs after every event. It is level-triggered: it looks at where things
 * are now and does whatever is due, so a late or sparse wake gives the same
 * result as a prompt one, just later.
 */
import { flushDueRefresh, maintainClock, recoverFromSuspend } from "./housekeeping";
import { isActive, serverNowOf, type Run } from "./run";
import { fadingStep, loadingStep, playingStep, recoveringStep, startCurrent } from "./steps";

/** Largest number of transport changes handled in one run. Guards against a step that never settles. */
const MAX_STEPS = 4;

function runTransportStep(run: Run): void {
  const serverNow = serverNowOf(run.state, run.now);
  const transport = run.state.transport;
  switch (transport.kind) {
    case "idle":
      if (serverNow !== null) {
        startCurrent(run, serverNow);
      }
      break;
    case "loading":
      loadingStep(run, transport.deck, serverNow);
      break;
    case "playing":
      playingStep(run, transport.deck, serverNow);
      break;
    case "fading":
      fadingStep(run, serverNow);
      break;
    case "recovering":
      recoveringStep(run, serverNow);
      break;
    default:
      // `failed` waits for the listener to press play.
      break;
  }
}

/** Runs housekeeping, then the transport step until the transport stops changing. */
export function settle(run: Run): void {
  recoverFromSuspend(run);
  flushDueRefresh(run);
  if (!isActive(run.state)) {
    return;
  }
  maintainClock(run);
  for (let step = 0; step < MAX_STEPS; step += 1) {
    const before = run.state.transport;
    runTransportStep(run);
    if (run.state.transport === before) {
      break;
    }
  }
}
