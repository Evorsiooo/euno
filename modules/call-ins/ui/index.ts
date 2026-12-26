import type { ClientModule } from "../../clientTypes";
import { callInsModuleManifest } from "../manifest";

export const callInsClientModule: ClientModule = {
  manifest: callInsModuleManifest,
  components: {
    caller: () => import("./caller-box").then((m) => m.CallerBox),
    desk: () => import("./call-desk").then((m) => m.CallDesk),
  },
};

export default callInsClientModule;
