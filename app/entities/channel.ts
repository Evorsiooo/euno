export type StreamMode = "auto-dj" | "live" | "reconnecting" | "offline";

export interface ChannelSummary {
  readonly id: string;
  readonly name: string;
  readonly tagline: string;
  readonly mode: StreamMode;
}

const MODE_LABELS: Record<StreamMode, string> = {
  "auto-dj": "Auto-DJ",
  live: "ON-AIR",
  reconnecting: "Reconnecting",
  offline: "Offline",
};

export function formatStreamModeLabel(mode: StreamMode): string {
  return MODE_LABELS[mode];
}
