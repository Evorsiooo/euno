/** The visitor's answer to "may this be kept on your device?", one per module that asks. */
const keyOf = (moduleId: string) => `euno.consent.${moduleId}`;

export type Answer = "yes" | "no" | null;

export function answerOf(moduleId: string): Answer {
  try {
    const stored = window.localStorage.getItem(keyOf(moduleId));
    return stored === "yes" || stored === "no" ? stored : null;
  } catch {
    return null;
  }
}

export function saveAnswer(moduleId: string, answer: "yes" | "no"): void {
  try {
    window.localStorage.setItem(keyOf(moduleId), answer);
  } catch {
    // Storage that refuses means the question comes back next time, and nothing else is kept either.
  }
}

export const consentGiven = (moduleId: string): boolean => answerOf(moduleId) === "yes";
