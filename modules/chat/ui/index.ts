import type { ClientModule } from "../../clientTypes";
import { chatModuleManifest } from "../manifest";

export const chatClientModule: ClientModule = {
  manifest: chatModuleManifest,
  components: {
    listener: () => import("./listener-chat").then((m) => m.ListenerChat),
    studio: () => import("./studio-chat").then((m) => m.StudioChat),
    muted: () => import("./muted-list").then((m) => m.MutedList),
  },
};

export default chatClientModule;
