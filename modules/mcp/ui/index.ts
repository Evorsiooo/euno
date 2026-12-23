import type { ClientModule } from "../../clientTypes";
import { mcpManifest } from "../manifest";

export const mcpClientModule: ClientModule = {
  manifest: mcpManifest,
  components: {
    connections: () => import("./connections").then((m) => m.Connections),
    connect: () => import("./connect").then((m) => m.Connect),
  },
};
