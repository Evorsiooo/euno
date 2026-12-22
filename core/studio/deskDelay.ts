/**
 * How far behind the desk listeners run, in seconds: the admin's value, but never less than one look at the show
 * plus the age a stored answer may have, or a change would be heard of after it was due.
 */
export function deskDelaySeconds(settings: { readonly deskDelaySeconds: number; readonly livePollSeconds: number; readonly syncCacheSeconds: number }): number {
  return Math.max(settings.deskDelaySeconds, settings.livePollSeconds + settings.syncCacheSeconds + 1);
}

const DESK_CHANGES: ReadonlySet<string> = new Set(["deck.load", "deck.play", "deck.pause", "deck.seek", "deck.gain", "deck.eq", "crossfader.set"]);

/** Whether a command changes what the desk sounds like. The headphone cue and the cue point do not. */
export function isDeskChange(type: string): boolean {
  return DESK_CHANGES.has(type);
}
