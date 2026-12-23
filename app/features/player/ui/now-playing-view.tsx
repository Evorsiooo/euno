import type { PlaybackStatus } from "../../../../core";
import { OutputField } from "../../../entities/output/output-field";
import { Button } from "../../../shared/ui/button";
import { LevelMeter } from "./level-meter";
import { SelectField } from "../../../shared/ui/select";
import { Slider } from "../../../shared/ui/slider";
import { QUALITY_CHOICES, type QualityChoice } from "../model/quality";
import { formatClock, showsPause, statusWords } from "../model/wording";
import { VoiceLine, type VoiceControls } from "./voice-line";

export type PlayerView = {
  readonly status: PlaybackStatus;
  /** Nothing was played yet in this visit, so there is no state to name. */
  readonly fresh?: boolean;
  readonly wantsPlay: boolean;
  /** `false` when the station has nothing to play yet (no source for the schedule). */
  readonly available: boolean;
  /** True until the first look for something to play has ended. */
  readonly checking: boolean;
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  readonly coverUrl: string | null;
  /** Elapsed and total length of the track on air, in ms, or `null`. `elapsedMs` is `null` where the time is not counted. */
  readonly progress: { readonly elapsedMs: number | null; readonly totalMs: number } | null;
};

type Props = {
  readonly view: PlayerView;
  readonly voice: VoiceControls;
  readonly volume: number;
  readonly onVolume: (percent: number) => void;
  readonly onMute: () => void;
  readonly onToggle: () => void;
  readonly quality: QualityChoice;
  readonly onQuality: (choice: QualityChoice) => void;
};

function Times({ progress }: { progress: PlayerView["progress"] }) {
  if (progress === null) return null;
  if (progress.elapsedMs === null) return <p className="text-caption tabular-nums text-fg-muted">Length {formatClock(progress.totalMs)}</p>;
  return (
    <p className="flex justify-between text-caption tabular-nums text-fg-muted">
      <span>{formatClock(progress.elapsedMs)}</span>
      <span>-{formatClock(progress.totalMs - progress.elapsedMs)}</span>
    </p>
  );
}

/** The larger view: cover, text, the long status line, times, volume, and the main button. */
export function NowPlayingView({ view, voice, volume, onVolume, onMute, onToggle, quality, onQuality }: Props) {
  const words = statusWords(view.status);
  const pause = showsPause(view.status, view.wantsPlay);
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex min-w-0 items-center gap-4">
        <span className="flex size-24 shrink-0 items-center justify-center overflow-hidden rounded-surface bg-surface-muted" aria-hidden="true">
          {view.coverUrl === null ? null : <img src={view.coverUrl} alt="" className="size-full object-cover" />}
        </span>
        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-title font-semibold break-anywhere">{view.title}</p>
          {view.artist === "" ? null : <p className="text-body break-anywhere">{view.artist}</p>}
          {view.album === "" ? null : <p className="text-caption text-fg-muted break-anywhere">{view.album}</p>}
          {view.fresh === true ? null : <p className="text-caption font-semibold">{words.mode}</p>}
        </div>
      </div>
      {words.note === null ? null : <p className="text-body text-fg-muted">{words.note}</p>}
      <VoiceLine voice={voice} className="" />
      <Times progress={view.progress} />
      {pause ? <LevelMeter /> : null}
      <Button variant="primary" size="primary" onClick={onToggle}>
        {pause ? "Pause" : view.status === "failed" ? "Try again" : "Play"}
      </Button>
      <Slider label="Volume" value={volume} min={0} max={100} step={5} onValueChange={onVolume} valueText={(v) => `${v} percent`} />
      <Button variant="secondary" aria-pressed={volume === 0} onClick={onMute} className="self-start">
        Mute
      </Button>
      <OutputField />
      <SelectField label="Audio quality" name="audio-quality" options={QUALITY_CHOICES} value={quality} onChange={(event) => onQuality(event.target.value as QualityChoice)} />
    </div>
  );
}
