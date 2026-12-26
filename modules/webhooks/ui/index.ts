import type { ClientModule } from "../../clientTypes";
import { webhooksManifest } from "../manifest";

export const webhooksClientModule: ClientModule = {
  manifest: webhooksManifest,
  components: { hooks: () => import("./hooks").then((m) => m.Webhooks) },
};

export default webhooksClientModule;
