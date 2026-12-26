import type { ClientModule } from "../../clientTypes";
import { reportsModuleManifest } from "../manifest";

export const reportsClientModule: ClientModule = {
  manifest: reportsModuleManifest,
  components: {
    report: () => import("./report-form").then((m) => m.ReportForm),
    list: () => import("./report-list").then((m) => m.ReportList),
  },
};

export default reportsClientModule;
