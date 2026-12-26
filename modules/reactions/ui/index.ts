import type { ClientModule } from "../../clientTypes";
import { reactionsManifest } from "../manifest";

export const reactionsClientModule: ClientModule = {
  manifest: reactionsManifest,
  components: {
    vote: () => import("./vote").then((m) => m.VoteButtons),
    counts: () => import("./counts").then((m) => m.VoteCounts),
  },
};

export default reactionsClientModule;
