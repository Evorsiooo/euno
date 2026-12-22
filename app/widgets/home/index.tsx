/**
 * The public Home with the player's Play in its largest block. A widget, so the two features do not know each other.
 */
import { HomeScreen } from "../../features/home/ui/home-screen";
import { togglePlayback } from "../../features/player/model/controls";
import { usePlayerAvailable, usePlayerChecking, usePlayerSnapshot } from "../../features/player/model/runtime";
import { showsPause } from "../../features/player/model/wording";
import { Button } from "../../shared/ui/button";

function HeroPlay() {
  const { status, wantsPlay } = usePlayerSnapshot();
  const available = usePlayerAvailable();
  const checking = usePlayerChecking();
  return (
    <Button variant="primary" size="primary" disabled={(!available || checking) && !wantsPlay} focusableWhenDisabled onClick={() => togglePlayback(status, wantsPlay)}>
      {showsPause(status, wantsPlay) ? "Pause" : "Listen"}
    </Button>
  );
}

export function Home() {
  return <HomeScreen play={<HeroPlay />} />;
}
