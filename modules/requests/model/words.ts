/** What a listener is told after asking for a song. A refusal says when to try again and never why. */
export function tryAgain(retryAfterSeconds: unknown): string {
  if (typeof retryAfterSeconds !== "number" || retryAfterSeconds <= 0) return "Try again later.";
  const minutes = Math.ceil(retryAfterSeconds / 60);
  if (minutes < 60) return minutes === 1 ? "Try again in 1 minute." : `Try again in ${minutes} minutes.`;
  const hours = Math.ceil(minutes / 60);
  return hours === 1 ? "Try again in 1 hour." : `Try again in ${hours} hours.`;
}

export const sent = (queued: boolean): string => (queued ? "Your request will play soon." : "The station has your request.");
