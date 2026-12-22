import type { BrowserEngineProfile } from "../../../../core";

/**
 * Which engine's habits the player must allow for (seeking, speed nudges). Every browser on an iPhone or iPad is
 * WebKit underneath, whatever it calls itself.
 */
export function browserEngine(userAgent: string, touchPoints: number): BrowserEngineProfile {
  const apple = /iPhone|iPad|iPod/.test(userAgent) || (userAgent.includes("Macintosh") && touchPoints > 1);
  if (apple) return "webkit";
  if (/Firefox\//.test(userAgent)) return "firefox";
  if (userAgent.includes("AppleWebKit") && !/Chrome|Chromium|Android/.test(userAgent)) return "webkit";
  return "standard";
}
