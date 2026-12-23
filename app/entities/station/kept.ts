const KEY = "euno.station";

/** The public settings answer of the last visit in this browser, or null. */
export function keptAnswer(): unknown {
  try {
    const text = window.localStorage.getItem(KEY);
    return text === null ? null : (JSON.parse(text) as unknown);
  } catch {
    return null;
  }
}

export function keepAnswer(body: unknown): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(body));
  } catch {
    // Storage is full or closed to this page: the next visit waits for the read again.
  }
}
