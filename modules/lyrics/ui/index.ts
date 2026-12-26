import type { ClientModule } from "../../clientTypes";
import { lyricsManifest } from "../manifest";

export const lyricsClientModule: ClientModule = {
  manifest: lyricsManifest,
  components: {
    words: () => import("./words").then((m) => m.Lyrics),
    track: () => import("./track").then((m) => m.TrackLyrics),
  },
};

export default lyricsClientModule;
