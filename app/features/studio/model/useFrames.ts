import { useEffect, useRef } from "react";
import { screenTimings } from "../../../entities/station/timings";

/** Whether the person or the station asked for less movement. */
export const still = (): boolean => window.matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.hasAttribute("data-lighter");

/**
 * Calls `draw` for a picture that moves with the music: every frame while `moving`, or only as often as the desk reads
 * its decks when less movement is asked for. It is also called after every render, so a change shows at once.
 */
export function useFrames(draw: () => void, moving: boolean): void {
  const latest = useRef(draw);
  useEffect(() => {
    latest.current = draw;
    draw();
  });
  // A still picture is drawn again when the window or the tablet turns.
  useEffect(() => {
    const again = () => latest.current();
    window.addEventListener("resize", again);
    return () => window.removeEventListener("resize", again);
  }, []);
  useEffect(() => {
    if (!moving) return undefined;
    if (still()) {
      const timer = window.setInterval(() => latest.current(), screenTimings().deskLookMs);
      return () => window.clearInterval(timer);
    }
    let frame = 0;
    const next = () => {
      latest.current();
      frame = window.requestAnimationFrame(next);
    };
    frame = window.requestAnimationFrame(next);
    return () => window.cancelAnimationFrame(frame);
  }, [moving]);
}
