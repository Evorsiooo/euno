/** One public replay, given the player's volume and its way back to the station: the two features do not know each other. */
import { useStation } from "../../entities/station/station";
import { Button } from "../../shared/ui/button";
import { setPlayerVolume, usePlayerVolume } from "../../features/player/model/runtime";
import { ReplayShowPage } from "../../features/replays/ui/replay-show-page";
import { ModuleSlot } from "../module-slot";
import { DesignLook } from "../module-slot/design";
import { backToLive } from "../player";

/** Who the station is, for someone who was sent the link to one replay. */
function Station({ onPress }: { onPress: () => void }) {
  const { name } = useStation();
  return (
    <Button variant="quiet" className="mx-12 self-center !text-fg" onClick={onPress}>
      {name}
    </Button>
  );
}

export function Replays({ search, onNavigate }: { search: string; onNavigate: (path: string) => void }) {
  const id = new URLSearchParams(search).get("show");
  const volume = usePlayerVolume();
  if (id === null || id === "") return null;
  return (
    <DesignLook search={search}>
      <ReplayShowPage key={id} above={<Station onPress={() => onNavigate("/")} />} below={<ModuleSlot id="replay.details" replayId={id} />} id={id} volume={volume} onVolume={setPlayerVolume} onBackToLive={backToLive} onBack={() => onNavigate("/replays")} />
    </DesignLook>
  );
}
