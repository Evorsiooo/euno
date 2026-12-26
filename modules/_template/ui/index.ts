import type { ClientModule } from "../../clientTypes";
import { templateModuleManifest } from "../manifest";

export const templateClientModule: ClientModule = {
  manifest: templateModuleManifest,
  components: { "note-box": () => import("./note-box").then((m) => m.NoteBox) },
};

export default templateClientModule;
