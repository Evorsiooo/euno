import type { ClientModule } from "../../clientTypes";
import { requestsManifest } from "../manifest";

export const requestsClientModule: ClientModule = {
  manifest: requestsManifest,
  components: {
    ask: () => import("./ask").then((m) => m.AskForSong),
    waiting: () => import("./waiting").then((m) => m.WaitingRequests),
    playlists: () => import("./playlists").then((m) => m.OpenPlaylists),
  },
};

export default requestsClientModule;
