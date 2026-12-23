/** The parts of the browser the deck host drives. Tests pass fakes. */

/** The part of an audio element the player uses. A real `HTMLAudioElement` fits; tests pass a fake. */
export interface DeckElement {
  src: string;
  crossOrigin?: string | null;
  preload: string;
  currentTime: number;
  playbackRate: number;
  preservesPitch: boolean;
  readonly duration: number;
  readonly ended: boolean;
  readonly paused?: boolean;
  readonly seeking?: boolean;
  play(): Promise<void>;
  pause(): void;
  load(): void;
  removeAttribute(name: string): void;
  addEventListener(type: string, listener: () => void, options?: { once?: boolean }): void;
}

export interface GainLike {
  cancelScheduledValues(time: number): unknown;
  setValueAtTime(value: number, time: number): unknown;
  linearRampToValueAtTime(value: number, time: number): unknown;
  setValueCurveAtTime?(values: Float32Array, time: number, duration: number): unknown;
  value: number;
}

/** A one-off sound source, as far as a jingle needs it. */
export type SoundSource = { buffer: unknown; onended: unknown; connect(next: unknown): unknown; start(): void; stop(): void };

/** Decoded audio, as far as an exact start needs it (`AudioBuffer`). */
export type DecodedSound = {
  readonly duration: number;
  readonly length: number;
  readonly numberOfChannels: number;
  readonly sampleRate: number;
  getChannelData(channel: number): Float32Array;
};

/** An `AudioBufferSourceNode` started and stopped on the audio clock. */
export type HeadSource = { buffer: unknown; connect(next: unknown): unknown; disconnect(): void; start(when: number, offset: number): void; stop(when?: number): void };

/** The part of the Web Audio context the player uses. */
export interface AudioContextLike {
  readonly currentTime: number;
  readonly state: string;
  resume(): Promise<void>;
  createGain(): { readonly gain: GainLike; connect(next: unknown): unknown };
  createMediaElementSource(element: DeckElement): { connect(next: unknown): { connect(next: unknown): unknown } };
  readonly destination: unknown;
  /** For the level meter; a context without it shows none. */
  createAnalyser?(): LevelSource;
  /** What the output device is playing now; a browser without it gets no correction for its output delay. */
  getOutputTimestamp?(): { readonly contextTime?: number; readonly performanceTime?: number };
  addEventListener(type: "statechange", listener: () => void): void;
  /** For jingle pads and exact starts; a context without them has neither. */
  decodeAudioData?(data: ArrayBuffer): Promise<unknown>;
  createBufferSource?(): unknown;
  createBuffer?(channels: number, length: number, sampleRate: number): unknown;
}

/** What the level meter reads. */
export type LevelSource = { readonly fftSize: number; getFloatTimeDomainData(into: Float32Array<ArrayBuffer>): void };

/** Timers the host uses. Tests replace them. */
export interface DeckTimers {
  setTimeout(run: () => void, ms: number): number;
  clearTimeout(id: number): void;
  setInterval(run: () => void, ms: number): number;
  clearInterval(id: number): void;
}
