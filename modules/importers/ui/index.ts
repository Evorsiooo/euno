import type { ClientModule } from "../../clientTypes";
import { importersManifest } from "../manifest";

export const importersClientModule: ClientModule = {
  manifest: importersManifest,
  components: {
    move: () => import("./move").then((m) => m.MoveFromAzuraCast),
    keys: () => import("./keys").then((m) => m.AccessKeys),
  },
};

export default importersClientModule;
