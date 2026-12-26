import { DEFAULT_EQ_MAX_DB, DEFAULT_EQ_MIN_DB } from "../../../../../core/studio/mixerGraph";
import type { StudioDeckId } from "../../../../../core/studio/protocolTypes";
import { Button } from "../../../../shared/ui/button";
import { Fader } from "../../../../shared/ui/fader";
import { Knob } from "../../../../shared/ui/knob";
import { Slider } from "../../../../shared/ui/slider";
import { studioDesk, useStudioDesk } from "../../model/show";
import { Meter } from "./meter";

const EQ = [["high", "High", "HI"], ["mid", "Mid", "MID"], ["low", "Low", "LOW"]] as const;
/** The deck's own level: it can be turned well down and a little up. */
const GAIN_DB = { min: -40, max: 6 } as const;

const db = (value: number) => `${value > 0 ? "+" : ""}${value} dB`;

/** One deck's side of the mixer: EQ knobs beside its fader and meter, and its headphone button. */
function Strip({ id }: { id: StudioDeckId }) {
  const deck = useStudioDesk().state.decks[id];
  const empty = deck.trackId === null;
  const eq = { low: deck.eq.lowDb, mid: deck.eq.midDb, high: deck.eq.highDb };
  const knobs = (
    <div className="flex flex-col items-center gap-1">
      {EQ.map(([band, name, caption]) => (
        <Knob key={band} label={`${name}, ${id}`} caption={caption} value={eq[band]} min={DEFAULT_EQ_MIN_DB} max={DEFAULT_EQ_MAX_DB} step={1} valueText={db} disabled={empty} onValueChange={(value) => studioDesk.fade(id, band, value)} />
      ))}
    </div>
  );
  const level = (
    <div className="flex flex-col items-center gap-1">
      <Button aria-label={`Headphones only, deck ${id}`} title="Hear only this deck yourself. Listeners are not affected." aria-pressed={deck.pfl} variant={deck.pfl ? "strong" : "secondary"} disabled={empty} onClick={() => studioDesk.cueDeck(id)}>
        CUE {id}
      </Button>
      <div className={id === "A" ? "flex items-center gap-0.5" : "flex flex-row-reverse items-center gap-0.5"}>
        <Fader label={`Level, ${id}`} value={deck.gainDb} min={GAIN_DB.min} max={GAIN_DB.max} step={1} valueText={db} disabled={empty} onValueChange={(value) => studioDesk.fade(id, "gain", value)} />
        <Meter id={id} />
      </div>
    </div>
  );
  return (
    <div className={id === "A" ? "flex items-start gap-1" : "flex flex-row-reverse items-start gap-1"}>
      {knobs}
      {level}
    </div>
  );
}

function Crossfader() {
  const { state } = useStudioDesk();
  const at = Math.round(state.crossfader.position * 100);
  const end = (name: string, shown: string, to: number) => (
    <Button aria-label={name} className="min-w-0 whitespace-nowrap" onClick={() => studioDesk.crossfade(to)}>
      {shown}
    </Button>
  );
  return (
    <section aria-label="Crossfader" className="flex w-full max-w-72 min-w-0 flex-col gap-1">
      <Slider label="Crossfader, from deck A to deck B" showLabel={false} value={at} min={-100} max={100} step={5} valueText={(v) => (v === 0 ? "Middle" : `${Math.abs(v)}% to deck ${v < 0 ? "A" : "B"}`)} onValueChange={(v) => studioDesk.crossfade(v / 100)} />
      <div className="grid min-w-0 grid-cols-3 gap-1">
        {end("Deck A", "A", -1)}
        {end("Middle", "Middle", 0)}
        {end("Deck B", "B", 1)}
      </div>
    </section>
  );
}

/** The mixer between the decks. */
export function Mixer() {
  return (
    <section aria-label="Mixer" className="desk-mixer flex min-w-0 flex-col items-center justify-between gap-2 rounded-surface border border-line bg-surface p-2">
      <div className="flex justify-center gap-3">
        <Strip id="A" />
        <Strip id="B" />
      </div>
      <Crossfader />
    </section>
  );
}
