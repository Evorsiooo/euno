import type { ClientModule } from "../../clientTypes";
import { adaptiveAutoDjManifest } from "../manifest";

/** Nothing of its own on screen: its settings are the form on the Modules page. */
export const adaptiveAutoDjClientModule: ClientModule = { manifest: adaptiveAutoDjManifest, components: {} };

export default adaptiveAutoDjClientModule;
