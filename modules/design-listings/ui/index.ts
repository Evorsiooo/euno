import type { ClientModule } from "../../clientTypes";
import { designListingsManifest as manifest } from "../manifest";

export default { manifest, components: { page: () => import("./page").then((m) => m.Page) } } satisfies ClientModule;
