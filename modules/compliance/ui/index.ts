import type { ClientModule } from "../../clientTypes";
import { complianceManifest } from "../manifest";

export const complianceClientModule: ClientModule = {
  manifest: complianceManifest,
  components: {
    rights: () => import("./rights").then((m) => m.TrackRights),
    reports: () => import("./reports").then((m) => m.LegalReports),
  },
};
