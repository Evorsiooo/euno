/** The public Replays pages, given the player's volume and its way back to the station: the two features do not know each other. */
import { setPlayerVolume, usePlayerVolume } from "../../features/player/model/runtime";
import { ReplayShowPage } from "../../features/replays/ui/replay-show-page";
import { ReplayListPage } from "../../features/replays/ui/replay-list-page";
import { ModuleSlot } from "../module-slot";
import { backToLive } from "../player";

export function Replays({ search, onNavigate }: { search: string; onNavigate: (path: string) => void }) {
  const id = new URLSearchParams(search).get("show");
  const volume = usePlayerVolume();
  if (id === null || id === "") return <ReplayListPage onOpen={(show) => onNavigate(`/replays?show=${encodeURIComponent(show)}`)} />;
  return <ReplayShowPage key={id} below={<ModuleSlot id="replay.details" replayId={id} />} id={id} volume={volume} onVolume={setPlayerVolume} onBackToLive={backToLive} onBack={() => onNavigate("/replays")} />;
}
