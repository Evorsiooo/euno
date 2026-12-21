/**
 * The persistent player as a widget, so the Public shell (which may not import features) can place it in the
 * `player.bar` slot. It sits outside the part of the page that changes, so it keeps playing between screens.
 * It is also where the player meets the live voice: the two features do not know each other.
 */
import { useStationPlayer } from "../../features/player/model/controls";
import { playerChannelId, usePlayerSnapshot, usePlayerVolume } from "../../features/player/model/runtime";
import { PlayerBar as Bar } from "../../features/player/ui/player-bar";
import { loadListenerDriver } from "../../features/voice-listener/model/drivers";
import { useListenerVoice } from "../../features/voice-listener/model/useListenerVoice";

export function PlayerBar() {
  useStationPlayer();
  const { wantsPlay } = usePlayerSnapshot();
  const volume = usePlayerVolume();
  // Voice runs only while the listener is playing, so a paused listener uses none of the voice allowance.
  const voice = useListenerVoice(playerChannelId(), wantsPlay, loadListenerDriver, volume / 100);
  return <Bar voice={voice} />;
}
