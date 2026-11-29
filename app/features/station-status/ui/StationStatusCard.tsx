import { computeProgressPermille } from "../../../../core";
import { formatStreamModeLabel, type ChannelSummary } from "../../../entities/channel";
import { Button, Surface } from "../../../shared/ui";
import type { AsyncViewState, StationStatusSnapshot } from "../model/useStationStatus";

export interface StationStatusCardProps {
  readonly channel: ChannelSummary;
  readonly state: AsyncViewState<StationStatusSnapshot>;
  readonly onRetry: () => void;
}

/**
 * Replaceable feature UI presenting channel status across all four mandatory
 * async states with zero direct network or platform imports.
 */
export function StationStatusCard({ channel, state, onRetry }: StationStatusCardProps) {
  const progressPermille = computeProgressPermille(0, 180_000);
  const modeLabel = formatStreamModeLabel(channel.mode);

  return (
    <Surface tone="elevated" bordered className="p-4 sm:p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-xs font-semibold tracking-wider text-ink-secondary uppercase">
            {modeLabel}
          </p>
          <h2
            data-testid="station-title"
            className="break-words text-xl font-bold leading-tight text-ink-primary sm:text-2xl"
          >
            {channel.name}
          </h2>
          <p
            data-testid="station-tagline"
            className="break-words text-sm text-ink-secondary"
          >
            {channel.tagline}
          </p>
        </div>

        <div className="shrink-0">
          <Button variant="secondary" onClick={onRetry}>
            Refresh
          </Button>
        </div>
      </div>

      <div className="mt-4 border-t border-border-subtle pt-4" aria-live="polite">
        {state.status === "loading" && (
          <p className="text-sm text-ink-secondary">Checking station control plane...</p>
        )}
        {state.status === "empty" && (
          <p className="text-sm text-ink-secondary">{state.reason}</p>
        )}
        {state.status === "populated" && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="inline-flex items-center gap-2 font-medium text-signal-synced">
              Control plane synced ({state.data.channelId})
            </span>
            <span className="euno-tabular text-xs text-ink-secondary">
              Timeline {progressPermille / 10}%
            </span>
          </div>
        )}
        {state.status === "error" && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="min-w-0 flex-1 break-words text-sm text-signal-error">
              {state.message}
            </p>
            <Button variant="primary" onClick={onRetry}>
              Retry
            </Button>
          </div>
        )}
      </div>
    </Surface>
  );
}
