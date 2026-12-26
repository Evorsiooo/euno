import type { ClientModule } from "../../clientTypes";
import { analyticsManifest } from "../manifest";

export const analyticsClientModule: ClientModule = {
  manifest: analyticsManifest,
  components: { report: () => import("./report").then((m) => m.ListeningReport) },
  listening: () => import("./listening").then((m) => m.startListening),
};

export default analyticsClientModule;
