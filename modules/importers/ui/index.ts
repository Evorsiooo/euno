import type { ClientModule } from "../../clientTypes";
import { importersManifest } from "../manifest";

export const importersClientModule: ClientModule = {
  manifest: importersManifest,
  components: {
    keys: () => import("./keys").then((m) => m.AccessKeys),
  },
};
