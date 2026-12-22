import {
  createTierLadderState,
  evaluateDeviceTierStep,
  getTierCapabilities,
  type DeviceHealthSample,
  type DeviceTier,
  type DeviceTierLadderState,
  type TierCapabilities,
  type TierLadderConfig,
  type TierManualOverride,
} from "../../../../core";

export type QualityChoice = TierManualOverride;
export const QUALITY_CHOICES: readonly { readonly value: QualityChoice; readonly label: string }[] = [
  { value: "auto", label: "Auto" },
  { value: "full", label: "Full" },
  { value: "lite", label: "Lite" },
];

const KEY = "euno.player.quality";

/** The listener's choice, kept on this device. Where the browser keeps nothing, it lasts for the visit. */
export function storedQuality(storage: Pick<Storage, "getItem"> | undefined): QualityChoice {
  try {
    const kept = storage?.getItem(KEY);
    return kept === "full" || kept === "lite" ? kept : "auto";
  } catch {
    return "auto";
  }
}

export function keepQuality(storage: Pick<Storage, "setItem"> | undefined, choice: QualityChoice): void {
  try {
    storage?.setItem(KEY, choice);
  } catch {
    // Not kept: the choice still holds for this visit.
  }
}

export type QualityOptions = {
  readonly choice: QualityChoice;
  readonly config: Partial<TierLadderConfig>;
  readonly monoNow: () => number;
  /** A crossfade is under way: the sound is not changed in the middle of it. */
  readonly fading: () => boolean;
  readonly apply: (capabilities: TierCapabilities) => void;
  /** The level the screen should look like. It does not wait for a fade to end. */
  readonly look?: (tier: DeviceTier) => void;
};

/** Holds the device's quality tier: the listener's choice, moved by how well the device keeps up. */
export class QualityControl {
  private state: DeviceTierLadderState;
  private applied: DeviceTier | null = null;

  constructor(private readonly o: QualityOptions) {
    this.state = createTierLadderState(o.choice, o.config);
    this.push();
  }

  get choice(): QualityChoice {
    return this.state.manualOverride;
  }

  choose(choice: QualityChoice): void {
    this.state = createTierLadderState(choice, this.state.config);
    this.push();
  }

  /** New station numbers; the listener's choice and the ladder start over from them. */
  configure(config: Partial<TierLadderConfig>): void {
    this.state = createTierLadderState(this.state.manualOverride, config);
    this.push();
  }

  sample(sample: DeviceHealthSample): void {
    this.state = evaluateDeviceTierStep(this.state, sample, Math.round(this.o.monoNow()), this.o.fading());
    this.push();
  }

  private push(): void {
    this.o.look?.(this.state.visualTier);
    if (this.state.audioTier === this.applied) return;
    this.applied = this.state.audioTier;
    this.o.apply(getTierCapabilities(this.applied));
  }
}
