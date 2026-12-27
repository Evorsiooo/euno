/** A design only draws: it has no routes, tables or settings. */
import type { ServerModule } from "../../serverTypes";
import { designStageManifest as manifest } from "../manifest";

export default { manifest } satisfies ServerModule;
