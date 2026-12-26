import type { ClientModule } from "../../clientTypes";
import { complianceManifest } from "../manifest";

export const complianceClientModule: ClientModule = {
  manifest: complianceManifest,
  components: {
    claims: () => import("./claims").then((m) => m.CopyrightClaims),
    contact: () => import("./contact").then((m) => m.CopyrightContact),
    rights: () => import("./rights").then((m) => m.TrackRights),
    reports: () => import("./reports").then((m) => m.LegalReports),
  },
};

export default complianceClientModule;
