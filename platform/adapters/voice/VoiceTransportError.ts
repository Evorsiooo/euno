import type { VoiceFailureKind } from "../../contracts";

/**
 * Failure from a voice provider. `message` is generic and safe to show;
 * `detail` holds provider specifics and goes to server logs only (ADR 0004).
 */
export class VoiceTransportError extends Error {
  readonly kind: VoiceFailureKind;
  readonly detail: string;

  constructor(kind: VoiceFailureKind, detail: string) {
    super("Voice is unavailable right now.");
    this.name = "VoiceTransportError";
    this.kind = kind;
    this.detail = detail;
  }
}
